import type { Content, ContentText, TableCell, TableCellProperties, TDocumentDefinitions } from 'pdfmake/interfaces'
import { adminNoteRuns, analyzeSaleNote, saleOrderNumbers, type SaleNoteRun } from '../domain/noteEmphasis'
import { lotQuantity, packagingSummary, PRODUCT_GROUP_LABELS, quantityBreakdownText, type LotQuantity } from '../domain/product'
import { formatDate } from './date'
import { HIDDEN_FROM_SALE_LABEL } from '../domain/saleVisibility'
import type { ComparedProduct, Product } from '../types'

export type NearDateReportLot = {
  productionDate: string
  quantityPacks: number | null
  /** Whole cartons or boxes of a product that does not convert to packs; `quantityPacks` is null then. */
  wholeQuantity?: LotQuantity
  /** The entered units, only when they cannot be converted to packs: "2 rổ + 3 túi". */
  quantityText?: string
  datePercent: number
}

export type NearDateReportProduct = {
  productCode: string
  productName: string
  vietnameseName: string
  packaging: string
  productGroup: string
  saleNote: string
  /** Admin reminder; only filled when an admin exports. */
  adminNote?: string
  /** Hidden from Sale accounts: printed in its own run at the end of the sheet, shaded. */
  hiddenFromSale?: boolean
  /** The outside warehouse also has near-date stock: written in Excel only, never on the Word or PDF sheet. */
  outsideWarehouse?: boolean
  isNewDate: boolean
  lots: NearDateReportLot[]
}

export type ReportPrintMode = 'monochrome' | 'color'
export type ReportTuning = { densityLevel: number; fontLevel: number }
export type ReportPageTarget = 2 | 3
export type ReportEmphasisField = 'productCode' | 'productName' | 'saleNote' | 'productionDate' | 'datePercent'
export type ReportEmphasis = string[]

export const DEFAULT_REPORT_TUNING: ReportTuning = { densityLevel: 0, fontLevel: 0 }

export function reportEmphasisKey(productCode: string, field: ReportEmphasisField, productionDate = '', datePercent: number | '' = '') {
  return [productCode,field,productionDate,String(datePercent)].join('|')
}

function emphasized(emphasis: ReportEmphasis, item: NearDateReportProduct, field: ReportEmphasisField, lot?: NearDateReportLot) {
  return emphasis.includes(reportEmphasisKey(item.productCode,field,lot?.productionDate??'',lot?.datePercent??''))
}

// A marked note is bolded clause by clause, so long notes do not turn the whole page bold.
export function saleNoteRuns(emphasis: ReportEmphasis, item: NearDateReportProduct): SaleNoteRun[] {
  return emphasized(emphasis,item,'saleNote') ? analyzeSaleNote(item.saleNote).runs : [{ text:item.saleNote, bold:false }]
}

export const ADMIN_NOTE_LABEL = 'Ghi chú lưu ý:'

function hasNote(item: NearDateReportProduct) {
  return Boolean(item.saleNote || item.adminNote)
}

// "6150G77061+6150G77067" has no break opportunity, so a long SO chain was cut in the middle of
// an SO. An invisible zero-width space after each "+" before a digit lets the line wrap there instead.
const BREAK_AFTER_PLUS = /\+(?=\d)/g
const withLineBreaksAfterPlus = (runs: SaleNoteRun[]) => runs.map((run) => ({ ...run, text: run.text.replace(BREAK_AFTER_PLUS, '+\u200B') }))

// The admin note sits right under the Sale note in the same cell, labelled and fully bold.
export function reportNoteRuns(emphasis: ReportEmphasis, item: NearDateReportProduct): SaleNoteRun[] {
  const sale = item.saleNote ? saleNoteRuns(emphasis,item) : []
  if (!item.adminNote) return sale.length ? withLineBreaksAfterPlus(sale) : [{ text:'', bold:false }]
  return withLineBreaksAfterPlus([...sale, ...adminNoteRuns(`${sale.length ? '\n' : ''}${ADMIN_NOTE_LABEL} ${item.adminNote}`)])
}

/** Every SO in the Sale and admin notes, written out in full, in the order the sheet prints them, repeats kept: one Excel column. */
export function reportSaleOrders(report: NearDateReportProduct[]) {
  return sortedReportByGroup(report).flatMap((item) => [...saleOrderNumbers(item.saleNote), ...saleOrderNumbers(item.adminNote ?? '')])
}

/** The SOs listed more than once, with how many times, in the order they first appear. */
export function repeatedSaleOrders(saleOrders: string[]) {
  const counts = new Map<string, number>()
  saleOrders.forEach((saleOrder) => counts.set(saleOrder, (counts.get(saleOrder) ?? 0) + 1))
  return [...counts].filter(([, count]) => count > 1).map(([saleOrder, count]) => ({ saleOrder, count }))
}

function pdfNoteRuns(runs: SaleNoteRun[]): Content {
  return runs.map(({ text, bold, saleOrder }) => saleOrder ? { text, bold, color: `#${SALE_ORDER_INK}` } : { text, bold })
}

export function reportAutoEmphasis(report: NearDateReportProduct[]): ReportEmphasis {
  return report.flatMap((item) => {
    const { runs, emphasizeName, designatedPercents } = analyzeSaleNote(item.saleNote)
    return [
      ...(emphasizeName ? [reportEmphasisKey(item.productCode,'productName')] : []),
      ...(runs.some((run) => run.bold) ? [reportEmphasisKey(item.productCode,'saleNote')] : []),
      ...item.lots.filter((lot) => lot.productionDate && designatedPercents.includes(lot.datePercent)).map((lot) => reportEmphasisKey(item.productCode,'datePercent',lot.productionDate,lot.datePercent)),
    ]
  })
}

type ReportSegment = {
  item: NearDateReportProduct
  lots: NearDateReportLot[]
  continued: boolean
  lotRowHeight?: number
}
type OptimizedLayout = { autoScale: number; segments: ReportSegment[]; pages: ReportSegment[][] }
type PdfMake = typeof import('pdfmake/build/pdfmake')['default']

const BRAND = '115E59'
const BRAND_LIGHT = 'CCFBF1'
const NOTE_FILL = 'FFF7D6'
// SOs are printed in dark red on both sheets: it stands out on screen and still prints dark in black and white.
export const SALE_ORDER_INK = 'C00000'
const BORDER = 'CBD5E1'
const MUTED = '64748B'
const A4_WIDTH = 595.28
const A4_HEIGHT = 841.89
const OPTIMIZED_PAGE_MARGINS: [number, number, number, number] = [10, 12, 10, 15]
const PDF_DEFAULT_STYLE = { font: 'Roboto', fontSize: 10, color: '#0F172A', lineHeight: 1.18 }
// Rows are measured with pdfMake itself, so only a tiny reserve is needed to keep
// the last row from being pushed onto an extra, almost empty page.
const OPTIMIZED_PAGE_RESERVE = 2
const MIN_AUTO_LAYOUT_SCALE = 0.78
const PRODUCT_GROUP_ORDER = ['Hàng đông lạnh', 'Hàng chill', 'Xúc xích tiệt trùng', 'Hàng thường']
// Products hidden from Sale are shaded on the sheet: violet in colour, mid grey so it still shows in black and white.
const HIDDEN_FILL = 'EDE9FE'
const HIDDEN_FILL_MONO = 'D4D4D4'
const HIDDEN_INK = '5B21B6'

function hiddenFill(item: NearDateReportProduct, monochrome: boolean, fallback = 'FFFFFF') {
  return item.hiddenFromSale ? (monochrome ? HIDDEN_FILL_MONO : HIDDEN_FILL) : fallback
}

/** The label in the group column. Hidden products form their own runs, so they never merge with the same group shown to Sale. */
export function reportGroupLabel(item: NearDateReportProduct) {
  return item.hiddenFromSale ? `${HIDDEN_FROM_SALE_LABEL}\n${item.productGroup}` : item.productGroup
}

function reportSummary(report: NearDateReportProduct[]) {
  const hidden = report.filter((item) => item.hiddenFromSale).length
  return `  •  ${report.length} mã  •  ${report.reduce((sum, item) => sum + item.lots.length, 0)} dòng NSX${hidden ? `  •  ${hidden} mã ẩn với Sale (cuối phiếu)` : ''}`
}

function reportTuningFactors(tuning: ReportTuning = DEFAULT_REPORT_TUNING) {
  const densityLevel = Math.max(-2, Math.min(2, Math.round(tuning.densityLevel)))
  const fontLevel = Math.max(-1, Math.min(2, Math.round(tuning.fontLevel)))
  return {
    density: [0.76, 0.88, 1, 1.14, 1.3][densityLevel + 2],
    font: [0.92, 1, 1.1, 1.2][fontLevel + 1],
  }
}

function tunedFontSize(size: number, tuning: ReportTuning) {
  return Math.round(size * reportTuningFactors(tuning).font * 10) / 10
}

function groupOrder(label: string) {
  const index = PRODUCT_GROUP_ORDER.indexOf(label)
  return index < 0 ? PRODUCT_GROUP_ORDER.length : index
}

// Products hidden from Sale go last, after every group, so they sit together at the end of the sheet.
function sortedReportByGroup(report: NearDateReportProduct[]) {
  return report.map((item,index)=>({item,index})).sort((left,right)=>Number(Boolean(left.item.hiddenFromSale))-Number(Boolean(right.item.hiddenFromSale))||groupOrder(left.item.productGroup)-groupOrder(right.item.productGroup)||left.index-right.index).map(({item})=>item)
}

function groupRowSpans(segments: ReportSegment[]) {
  const spans = new Map<number,number>()
  let offset = 0
  while (offset < segments.length) {
    const label = reportGroupLabel(segments[offset].item)
    let end = offset
    let rows = 0
    while (end < segments.length && reportGroupLabel(segments[end].item) === label) {
      rows += segments[end].lots.length
      end += 1
    }
    spans.set(offset,rows)
    offset = end
  }
  return spans
}

export function fileDate(date: string) {
  const [year, month, day] = date.split('-')
  return year && month && day ? `${day}-${month}-${year}` : date
}

function numberText(value: number | null) {
  return value === null ? '—' : new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(value)
}

/** Number and unit printed in the quantity column: packs as a small "g", whole cartons and boxes spelled out. */
function quantityParts(lot: NearDateReportLot) {
  if (lot.wholeQuantity) return { value: numberText(lot.wholeQuantity.value), unit: ` ${lot.wholeQuantity.unit}`, whole: true }
  return lot.quantityPacks === null ? null : { value: numberText(lot.quantityPacks), unit: ' g', whole: false }
}

function reportSegments(report: NearDateReportProduct[]): ReportSegment[] {
  const result: ReportSegment[] = []
  report.forEach((item) => {
    const lots = item.lots.length ? item.lots : [{ productionDate: '', quantityPacks: null, datePercent: 0 }]
    for (let offset = 0; offset < lots.length; offset += 8) {
      result.push({ item, lots: lots.slice(offset, offset + 8), continued: offset > 0 })
    }
  })
  return result
}

let pdfMakeLoader: Promise<PdfMake> | undefined

function loadPdfMake() {
  pdfMakeLoader ??= Promise.all([
    import('pdfmake/build/pdfmake'),
    import('pdfmake/build/fonts/Roboto'),
  ]).then(([{ default: pdfMake }, { default: roboto }]) => {
    pdfMake.addFontContainer(roboto)
    return pdfMake
  }).catch((error) => {
    pdfMakeLoader = undefined
    throw error
  })
  return pdfMakeLoader
}

// The date is returned on its own so it can be printed larger: sheets of consecutive days must be told apart at a glance.
function optimizedTitleParts(report: NearDateReportProduct[], date: string) {
  return { label: 'DANH SÁCH HÀNG CẬN DATE  •  ', date: formatDate(date), summary: reportSummary(report) }
}

function optimizedPdfCells(printMode: ReportPrintMode, tuning: ReportTuning, autoScale: number, emphasis: ReportEmphasis) {
  const monochrome = printMode === 'monochrome'
  const { density } = reportTuningFactors(tuning)
  const effectiveDensity = density*autoScale
  const font = (size: number) => Math.round(tunedFontSize(size,tuning)*autoScale*10)/10
  const margin = (value: [number,number,number,number]): [number,number,number,number] => [value[0],value[1]*effectiveDensity,value[2],value[3]*effectiveDensity]
  // Density changes the line spacing as well as the padding, so "Co dòng/Giãn dòng" stays visible.
  const lineHeight = Math.min(1.45, Math.max(1, Math.round(1.18*density*(0.5+autoScale/2)*100)/100))
  const textMargin = margin([2.5,2,2.5,2])
  const lotMargin = margin([1,2,1,2])
  const innerLineWidth = monochrome ? 0.55 : 0.45
  const vLineWidth = (lineIndex: number) => monochrome ? (lineIndex === 0 || lineIndex === 7 ? 0.9 : 0.45) : 0.4
  // A '*' column is sized from the content of the whole table, so a long unbreakable word
  // (a link, a code) gave the note column a different width when measuring every product
  // than when drawing one page. A fixed width keeps note wrapping identical in both passes.
  const fixedWidths = [132, 46, 66, 52, 40]
  const groupWidth = 55
  const tableWidth = A4_WIDTH - OPTIMIZED_PAGE_MARGINS[0] - OPTIMIZED_PAGE_MARGINS[2]
  const noteWidth = tableWidth - [...fixedWidths, groupWidth].reduce((sum, width) => sum + width, 0) - Array.from({ length: 8 }, (_, index) => vLineWidth(index)).reduce((sum, width) => sum + width, 0)
  return {
    innerLineWidth,
    widths: [...fixedWidths, noteWidth, groupWidth] as (number | string)[],
    title: ({ label, date, summary }: ReturnType<typeof optimizedTitleParts>): Content => ({ text: [label, { text: date, fontSize: font(12) }, summary], bold: true, alignment: 'center', color: monochrome ? '#000000' : `#${BRAND}`, fontSize: font(9), margin: [0,0,0,5] }),
    header: (): TableCell[] => ['TÊN SẢN PHẨM', 'MỚI?', 'NSX', 'SL (GÓI)', '%', 'GHI CHÚ SALE', 'NHÓM'].map((label) => pdfCell(label, {
      bold: true,
      color: monochrome ? '#000000' : `#${BRAND}`,
      fillColor: monochrome ? '#E7E7E7' : `#${BRAND_LIGHT}`,
      alignment: 'center',
      fontSize: font(7),
      margin: margin([2,2,2,2]),
    })),
    layout: {
      hLineColor: () => monochrome ? '#000000' : `#${BORDER}`,
      vLineColor: () => monochrome ? '#000000' : `#${BORDER}`,
      hLineWidth: (lineIndex: number) => lineIndex === 0 && monochrome ? 1 : innerLineWidth,
      vLineWidth,
      paddingLeft: () => 0,
      paddingRight: () => 0,
      paddingTop: () => 0,
      paddingBottom: () => 0,
    },
    name: (item: NearDateReportProduct, continued: boolean, rowSpan: number) => pdfCell([...(item.hiddenFromSale?[{text:`■ ${HIDDEN_FROM_SALE_LABEL}\n`,bold:true,color:monochrome?'#000000':`#${HIDDEN_INK}`,fontSize:font(6.8)}]:[]),{text:`${item.vietnameseName || item.productName || 'Chưa bổ sung tên'}${continued?' (tiếp)':''}`,bold:emphasized(emphasis,item,'productCode')||emphasized(emphasis,item,'productName'),color:monochrome?'#000000':`#${BRAND}`,fontSize:font(8.8)}],{rowSpan,alignment:'left',fillColor:`#${hiddenFill(item,monochrome)}`,lineHeight,margin:textMargin}),
    isNew: (item: NearDateReportProduct, rowSpan: number) => pdfCell(item.isNewDate?'CÓ':'KHÔNG',{rowSpan,bold:true,color:monochrome?'#000000':`#${BRAND}`,alignment:'center',fontSize:font(7),lineHeight,margin:lotMargin}),
    productionDate: (item: NearDateReportProduct, lot: NearDateReportLot, id?: string) => pdfCell(lot.productionDate?formatDate(lot.productionDate):'—',{id,bold:emphasized(emphasis,item,'productionDate',lot),alignment:'center',fontSize:font(7.5),lineHeight,margin:lotMargin}),
    quantity: (lot: NearDateReportLot) => pdfCell(pdfQuantity(lot,font(7.7)),{alignment:'center',lineHeight,margin:lotMargin}),
    datePercent: (item: NearDateReportProduct, lot: NearDateReportLot) => pdfCell(lot.productionDate?`${lot.datePercent}%`:'—',{bold:emphasized(emphasis,item,'datePercent',lot),color:monochrome?'#000000':`#${BRAND}`,alignment:'center',fontSize:font(8.5),lineHeight,margin:lotMargin}),
    note: (item: NearDateReportProduct, rowSpan: number) => pdfCell(pdfNoteRuns(reportNoteRuns(emphasis,item)),{rowSpan,color:monochrome?'#000000':hasNote(item)?'#422006':`#${MUTED}`,alignment:hasNote(item)?'left':'center',fillColor:hasNote(item)&&!monochrome?`#${NOTE_FILL}`:'#FFFFFF',fontSize:font(7.6),lineHeight,margin:textMargin}),
    group: (label: string, rowSpan: number, border?: [boolean,boolean,boolean,boolean], item?: NearDateReportProduct) => pdfCell(label,{rowSpan,border,bold:true,alignment:'center',fillColor:item?`#${hiddenFill(item,monochrome)}`:undefined,fontSize:font(6.5),lineHeight,margin:lotMargin}),
    blank: () => pdfCell('', { fontSize: font(6.5), lineHeight, margin: lotMargin }),
  }
}

function continuedGroupLabel(label: string) {
  return `${label} (tiếp)`
}

// Lays every segment out once on a very tall page and reads back the real row positions.
// This replaces character-count estimates, so pages can be filled right to the bottom.
async function measureOptimizedLayout(pdfMake: PdfMake, report: NearDateReportProduct[], date: string, printMode: ReportPrintMode, tuning: ReportTuning, emphasis: ReportEmphasis, autoScale: number): Promise<OptimizedLayout> {
  const cells = optimizedPdfCells(printMode,tuning,autoScale,emphasis)
  const segments = reportSegments(report)
  const sampleItem = report[0]
  const sampleLot: NearDateReportLot = { productionDate: '2026-12-31', quantityPacks: 88_888, datePercent: 100 }
  const groupLabels = [...new Set(segments.map((segment) => reportGroupLabel(segment.item)))].flatMap((label) => [label, continuedGroupLabel(label)])
  const probeRow = (id: string, group = ''): TableCell[] => [cells.blank(), cells.blank(), cells.productionDate(sampleItem,sampleLot,id), cells.quantity(sampleLot), cells.datePercent(sampleItem,sampleLot), cells.blank(), group ? cells.group(group,1) : cells.blank()]
  const body: TableCell[][] = [
    cells.header(),
    ...segments.map(({ item, lots, continued }, index) => [cells.name(item,continued,1), cells.isNew(item,1), cells.productionDate(item,lots[0],`segment-${index}`), cells.quantity(lots[0]), cells.datePercent(item,lots[0]), cells.note(item,1), cells.blank()]),
    probeRow('lot'),
    ...groupLabels.map((label, index) => probeRow(`group-${index}`, label)),
    probeRow('end'),
  ]
  const tops = new Map<string, number>()
  await pdfMake.createPdf({
    pageSize: { width: A4_WIDTH, height: Math.max(A4_HEIGHT, body.length * 160) },
    pageMargins: OPTIMIZED_PAGE_MARGINS,
    defaultStyle: PDF_DEFAULT_STYLE,
    content: [cells.title(optimizedTitleParts(report,date)), { table: { widths: cells.widths, body }, layout: cells.layout } as Content],
    pageBreakBefore: (node) => {
      if (node.id && node.startPosition) tops.set(node.id, node.startPosition.top)
      return false
    },
  }).getBuffer()
  const ids = [...segments.map((_, index) => `segment-${index}`), 'lot', ...groupLabels.map((_, index) => `group-${index}`), 'end']
  const pitch = (index: number) => (tops.get(ids[index + 1]) ?? 0) - (tops.get(ids[index]) ?? 0)
  const lotPitch = pitch(segments.length)
  const groupHeights = new Map(groupLabels.map((label, index) => [label, pitch(segments.length + 1 + index)]))
  const measured = segments.map((segment, index) => {
    // pdfMake gives a row-span cell only the sum of the row heights, without the lines between them.
    const spanHeight = pitch(index) - cells.innerLineWidth
    const lotRowHeight = Math.max(lotPitch - cells.innerLineWidth, spanHeight / segment.lots.length)
    return { ...segment, lotRowHeight: Math.ceil(lotRowHeight * 10) / 10 }
  })
  const segmentHeight = (segment: ReportSegment) => segment.lots.length * ((segment.lotRowHeight ?? 0) + cells.innerLineWidth)
  // The group label sits in the first lot row of each group run; a label taller than
  // that row makes the row grow, so the page height includes the difference.
  const pageHeight = (page: ReportSegment[], previousGroup?: string) => page.reduce((height, segment, index) => {
    const label = reportGroupLabel(segment.item)
    const runStart = index === 0 || reportGroupLabel(page[index - 1].item) !== label
    if (!runStart) return height + segmentHeight(segment)
    const groupHeight = groupHeights.get(index === 0 && previousGroup === label ? continuedGroupLabel(label) : label) ?? 0
    return height + segmentHeight(segment) + Math.max(0, groupHeight - (segment.lotRowHeight ?? 0) - cells.innerLineWidth)
  }, 0)
  const available = A4_HEIGHT - OPTIMIZED_PAGE_MARGINS[3] - OPTIMIZED_PAGE_RESERVE - (tops.get(ids[0]) ?? 0)
  const pages: ReportSegment[][] = []
  let page: ReportSegment[] = []
  measured.forEach((segment) => {
    const lastOnPreviousPage = pages.at(-1)?.at(-1)
    const previousGroup = lastOnPreviousPage ? reportGroupLabel(lastOnPreviousPage.item) : undefined
    if (page.length && pageHeight([...page, segment], previousGroup) > available) {
      pages.push(page)
      page = []
    }
    page.push(segment)
  })
  if (page.length) pages.push(page)
  return { autoScale, segments: measured, pages }
}

async function resolveOptimizedLayout(report: NearDateReportProduct[], date: string, printMode: ReportPrintMode, tuning: ReportTuning, emphasis: ReportEmphasis, pageTarget: ReportPageTarget): Promise<OptimizedLayout> {
  const pdfMake = await loadPdfMake()
  const measure = (autoScale: number) => measureOptimizedLayout(pdfMake,report,date,printMode,tuning,emphasis,autoScale)
  const natural = await measure(1)
  if (natural.pages.length <= pageTarget) return natural
  let best = await measure(MIN_AUTO_LAYOUT_SCALE)
  if (best.pages.length > pageTarget) return best
  // Largest scale that still reaches the page target, so text is only shrunk as much as needed.
  let low = MIN_AUTO_LAYOUT_SCALE
  let high = 1
  while (high - low > 0.015) {
    const middle = Math.round((low + high) * 50) / 100
    const candidate = await measure(middle)
    if (candidate.pages.length <= pageTarget) {
      best = candidate
      low = middle
    } else high = middle
  }
  return best
}

const optimizedLayoutCache = new Map<string, Promise<OptimizedLayout>>()

function cachedOptimizedLayout(report: NearDateReportProduct[], date: string, printMode: ReportPrintMode, tuning: ReportTuning, emphasis: ReportEmphasis, pageTarget: ReportPageTarget) {
  const key = JSON.stringify([report, date, printMode, tuning, [...emphasis].sort(), pageTarget])
  let layout = optimizedLayoutCache.get(key)
  if (!layout) {
    layout = resolveOptimizedLayout(report,date,printMode,tuning,emphasis,pageTarget)
    layout.catch(() => optimizedLayoutCache.delete(key))
    optimizedLayoutCache.set(key, layout)
    if (optimizedLayoutCache.size > 8) optimizedLayoutCache.delete(optimizedLayoutCache.keys().next().value!)
  }
  return layout
}

export async function estimateOptimizedPageCount(report: NearDateReportProduct[], date: string, printMode: ReportPrintMode = 'monochrome', tuning: ReportTuning = DEFAULT_REPORT_TUNING, emphasis: ReportEmphasis = [], pageTarget: ReportPageTarget = 2): Promise<number> {
  if (!report.length) return 1
  return (await cachedOptimizedLayout(sortedReportByGroup(report),date,printMode,tuning,emphasis,pageTarget)).pages.length
}

export function prepareNearDateReport(rows: ComparedProduct[], products: Product[], includeAdminNote = false): NearDateReportProduct[] {
  const prepared = rows.flatMap((row) => {
    if (!row.current) return []
    const product = products.find((item) => item.id === row.productId)
    const grouped = new Map<string, { productionDate: string; datePercent: number; quantity: LotQuantity | null; quantityText: string }>()
    for (const lot of row.current.lots) {
      const quantity = lotQuantity(lot, product)
      const quantityText = quantityBreakdownText(lot)
      const key = `${lot.productionDate}|${lot.datePercent}`
      const existing = grouped.get(key)
      if (existing) {
        existing.quantity = existing.quantity && quantity && existing.quantity.unit === quantity.unit ? { value: existing.quantity.value + quantity.value, unit: quantity.unit } : null
        existing.quantityText += ` + ${quantityText}`
      } else {
        grouped.set(key, { productionDate: lot.productionDate, quantity, datePercent: lot.datePercent, quantityText })
      }
    }
    const lots = [...grouped.values()].map(({ quantity, quantityText, ...lot }): NearDateReportLot => !quantity ? { ...lot, quantityPacks: null, quantityText } : quantity.unit === 'gói' ? { ...lot, quantityPacks: quantity.value } : { ...lot, quantityPacks: null, wholeQuantity: quantity }).sort((a, b) => a.productionDate.localeCompare(b.productionDate) || a.datePercent - b.datePercent)
    return [{
      productCode: row.productCode,
      productName: row.productName,
      vietnameseName: row.vietnameseName,
      packaging: product ? packagingSummary(product) : 'Chưa bổ sung quy cách',
      productGroup: product ? PRODUCT_GROUP_LABELS[product.productGroup] : 'Chưa phân nhóm',
      hiddenFromSale: Boolean(row.current.hiddenFromSale),
      outsideWarehouse: Boolean(row.current.outsideWarehouse),
      saleNote: row.current.saleNote?.trim() ?? '',
      adminNote: includeAdminNote ? row.current.adminNote?.trim() ?? '' : '',
      isNewDate: row.current.isNewDate,
      lots,
    }]
  })
  return sortedReportByGroup(prepared)
}

export function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function createNearDateWordBlob(report: NearDateReportProduct[], date: string, printMode: ReportPrintMode = 'monochrome', tuning: ReportTuning = DEFAULT_REPORT_TUNING, emphasis: ReportEmphasis = [], pageTarget: ReportPageTarget = 2) {
  const {
    AlignmentType,
    BorderStyle,
    Document,
    Footer,
    Header,
    HeightRule,
    PageNumber,
    Packer,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableLayoutType,
    TableRow,
    TextRun,
    VerticalAlign,
    WidthType,
  } = await import('docx')

  report = sortedReportByGroup(report)
  const monochrome = printMode === 'monochrome'
  const border = { style: BorderStyle.SINGLE, size: monochrome ? 8 : 4, color: monochrome ? '000000' : BORDER }
  const borders = { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border }
  const cell = (children: InstanceType<typeof Paragraph>[], width: number, options: { fill?: string; span?: number; rowSpan?: number; verticalAlign?: 'top' | 'center' | 'bottom'; borders?: typeof borders; margins?: { top: number; bottom: number; left: number; right: number } } = {}) => new TableCell({
    children,
    width: { size: width, type: WidthType.DXA },
    columnSpan: options.span,
    rowSpan: options.rowSpan,
    margins: options.margins,
    verticalAlign: options.verticalAlign ?? VerticalAlign.CENTER,
    shading: options.fill ? { type: ShadingType.CLEAR, fill: options.fill } : undefined,
    borders: options.borders,
  })
  // Word ignores "\n" inside a run, so each line of a Sale note becomes its own run after a break.
  const textRuns = (text: string | SaleNoteRun[], options: { bold?: boolean; color?: string; size: number }) => (typeof text === 'string' ? [{ text, bold: Boolean(options.bold) }] as SaleNoteRun[] : text).flatMap((run) => run.text.split('\n').map((line, index) => new TextRun({ text: line, bold: run.bold, color: run.saleOrder ? SALE_ORDER_INK : options.color, size: options.size, font: 'Arial', break: index ? 1 : undefined })))
  const quantityParagraph = (parts: ReturnType<typeof quantityParts>, options: { size: number; align?: typeof AlignmentType[keyof typeof AlignmentType]; keepNext?: boolean; line?: number }) => new Paragraph({
    alignment: options.align,
    keepNext: options.keepNext,
    spacing: { before:0, after:0, line:options.line ?? 276 },
    children: !parts
      ? [new TextRun({ text:'—', size:options.size, font:'Arial' })]
      : [
        new TextRun({ text:parts.value, size:options.size, font:'Arial' }),
        new TextRun({ text:parts.unit, size:Math.round(options.size*0.8), bold:parts.whole, color:parts.whole ? undefined : MUTED, font:'Arial' }),
      ],
  })

  const children: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = []
  if (!report.length) {
    children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 300 }, children: [new TextRun({ text: 'Không có dữ liệu phù hợp để xuất.', color: MUTED, size: 24, font: 'Arial' })] }))
  }

  let optimizedHeader: InstanceType<typeof Header> | undefined
  if (report.length) {
    const layout = await cachedOptimizedLayout(report,date,printMode,tuning,emphasis,pageTarget)
    const { density } = reportTuningFactors(tuning)
    const effectiveDensity = density*layout.autoScale
    const lineHeight = Math.min(1.45, Math.max(1, 1.18*density*(0.5+layout.autoScale/2)))
    const optimizedLine = Math.round(240*lineHeight/1.18)
    const optimizedFontSize = (size: number) => Math.round(tunedFontSize(size,tuning)*layout.autoScale*10)/10
    // Same column widths as the PDF (points × 20), so notes wrap the same way in both files.
    const optimizedWidths = [2640, 920, 1320, 1040, 800, 3680, 1100]
    const optimizedTotal = optimizedWidths.reduce((sum, width) => sum + width, 0)
    const optimizedMargins = { top: Math.round(28*effectiveDensity), bottom: Math.round(28*effectiveDensity), left: 45, right: 45 }
    const optimizedParagraph = (text: string | SaleNoteRun[], options: { bold?: boolean; color?: string; size?: number; align?: typeof AlignmentType[keyof typeof AlignmentType]; keepNext?: boolean } = {}) => new Paragraph({
      alignment: options.align,
      keepNext: options.keepNext,
      spacing: { before: 0, after: 0, line: optimizedLine },
      children: textRuns(text, { bold: options.bold, color: options.color, size: optimizedFontSize(options.size ?? 14) }),
    })
    optimizedHeader = new Header({ children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 0 },
      children: (({ label, date: dateText, summary }) => [
        new TextRun({ text: label, bold: true, color: monochrome ? '000000' : BRAND, size: optimizedFontSize(18), font: 'Arial' }),
        new TextRun({ text: dateText, bold: true, color: monochrome ? '000000' : BRAND, size: optimizedFontSize(24), font: 'Arial' }),
        new TextRun({ text: summary, bold: true, color: monochrome ? '000000' : BRAND, size: optimizedFontSize(18), font: 'Arial' }),
      ])(optimizedTitleParts(report,date)),
    })] })
    const productBorder = { style: BorderStyle.SINGLE, size: monochrome ? 12 : 7, color: monochrome ? '000000' : BRAND }
    const segments = layout.segments
    const groupSpans = groupRowSpans(segments)
    // One continuous table: Word repeats the header row and fills every page itself,
    // while keepNext holds the rows of one product together.
    const rows: InstanceType<typeof TableRow>[] = [new TableRow({
      cantSplit: true,
      tableHeader: true,
      children: ['TÊN SẢN PHẨM', 'MỚI?', 'NSX', 'SL (GÓI)', '%', 'GHI CHÚ SALE', 'NHÓM'].map((label, index) => cell([
        optimizedParagraph(label, { bold: true, color: monochrome ? '000000' : BRAND, size: 14, align: AlignmentType.CENTER }),
      ], optimizedWidths[index], { fill: monochrome ? 'E7E7E7' : BRAND_LIGHT, margins: optimizedMargins })),
    })]
    segments.forEach(({ item, lots, continued, lotRowHeight }, segmentIndex) => {
      const rowHeight = Math.ceil((lotRowHeight ?? 12) * 20)
      lots.forEach((lot, lotIndex) => {
        const first = lotIndex === 0
        const last = lotIndex === lots.length - 1
        const keepNext = !last
        const rowBorder = { top: first ? productBorder : border, bottom: last ? productBorder : border, left: border, right: border, insideHorizontal: border, insideVertical: border }
        const rowCells: InstanceType<typeof TableCell>[] = []
        if (first) rowCells.push(cell([
          ...(item.hiddenFromSale ? [optimizedParagraph(`■ ${HIDDEN_FROM_SALE_LABEL}`, { bold: true, color: monochrome ? '000000' : HIDDEN_INK, size: 13, keepNext: true })] : []),
          optimizedParagraph(`${item.vietnameseName || item.productName || 'Chưa bổ sung tên'}${continued ? ' (tiếp)' : ''}`, { bold: emphasized(emphasis,item,'productCode')||emphasized(emphasis,item,'productName'), color: monochrome ? '000000' : BRAND, size: 18, keepNext }),
        ], optimizedWidths[0], { rowSpan: lots.length, verticalAlign: VerticalAlign.TOP, fill: hiddenFill(item,monochrome), borders: rowBorder, margins: optimizedMargins }))
        if (first) rowCells.push(cell([
          optimizedParagraph(item.isNewDate ? 'CÓ' : 'KHÔNG', { bold: true, color: monochrome ? '000000' : BRAND, size: 13, align: AlignmentType.CENTER, keepNext }),
        ], optimizedWidths[1], { rowSpan: lots.length, borders: rowBorder, margins: optimizedMargins }))
        rowCells.push(
          cell([optimizedParagraph(lot.productionDate ? formatDate(lot.productionDate) : '—', { bold: emphasized(emphasis,item,'productionDate',lot), size: 14, align: AlignmentType.CENTER, keepNext })], optimizedWidths[2], { borders: rowBorder, margins: optimizedMargins }),
          cell([quantityParagraph(quantityParts(lot), { size:optimizedFontSize(15), align:AlignmentType.CENTER, keepNext, line:optimizedLine })], optimizedWidths[3], { borders: rowBorder, margins: optimizedMargins }),
          cell([optimizedParagraph(lot.productionDate ? `${lot.datePercent}%` : '—', { bold: emphasized(emphasis,item,'datePercent',lot), color: monochrome ? '000000' : BRAND, size: 17, align: AlignmentType.CENTER, keepNext })], optimizedWidths[4], { borders: rowBorder, margins: optimizedMargins }),
        )
        if (first) rowCells.push(cell([
          optimizedParagraph(reportNoteRuns(emphasis,item), { color: monochrome ? '000000' : '422006', size: hasNote(item) ? 15 : 10, keepNext }),
        ], optimizedWidths[5], {
          rowSpan: lots.length,
          verticalAlign: hasNote(item) ? VerticalAlign.TOP : VerticalAlign.CENTER,
          fill: hasNote(item) && !monochrome ? NOTE_FILL : 'FFFFFF',
          borders: rowBorder,
          margins: optimizedMargins,
        }))
        const groupSpan = groupSpans.get(segmentIndex)
        if (first && groupSpan) rowCells.push(cell([
          optimizedParagraph(reportGroupLabel(item), { bold: true, size: 12, align: AlignmentType.CENTER }),
        ], optimizedWidths[6], { rowSpan: groupSpan, fill: item.hiddenFromSale ? hiddenFill(item,monochrome) : undefined, borders: rowBorder, margins: optimizedMargins }))
        rows.push(new TableRow({ cantSplit: true, height: { value: rowHeight, rule: HeightRule.ATLEAST }, children: rowCells }))
      })
    })
    children.push(new Table({ width: { size: optimizedTotal, type: WidthType.DXA }, columnWidths: optimizedWidths, layout: TableLayoutType.FIXED, borders, rows }))
  }

  const documentFile = new Document({
    creator: 'Chat Cận Date',
    title: `Danh sách hàng cận date ${formatDate(date)} - mục tiêu ${pageTarget} trang`,
    // docx fills the hidden cells under a merged cell with an empty default paragraph. In the
    // sheet that paragraph must be tiny, or every lot row grows past the PDF height.
    styles: { default: { document: { run: { font: 'Arial', size: 2 }, paragraph: { spacing: { before: 0, after: 0, line: 240 } } } } },
    sections: [{
      properties: {
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 360, right: 200, bottom: 280, left: 200, header: 100, footer: 100 },
        },
      },
      headers: optimizedHeader ? { default: optimizedHeader } : undefined,
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ children: ['Trang ', PageNumber.CURRENT], color: MUTED, size: 17, font: 'Arial' })] })] }) },
      children,
    }],
  })
  return Packer.toBlob(documentFile)
}

function pdfCell(text: Content, options: Omit<Partial<ContentText & TableCellProperties>, 'text'> & { id?: string } = {}): TableCell {
  return { text, margin: [8, 7, 8, 7], ...options } as ContentText & TableCellProperties
}

function pdfQuantity(lot: NearDateReportLot, fontSize: number): Content {
  const parts = quantityParts(lot)
  if (!parts) return { text:'—', fontSize }
  return [
    { text:parts.value, fontSize },
    { text:parts.unit, fontSize:Math.round(fontSize*0.8*10)/10, ...(parts.whole ? { bold:true } : { color:`#${MUTED}` }) },
  ] as Content
}

export async function createNearDatePdfBlob(report: NearDateReportProduct[], date: string, printMode: ReportPrintMode = 'monochrome', tuning: ReportTuning = DEFAULT_REPORT_TUNING, emphasis: ReportEmphasis = [], pageTarget: ReportPageTarget = 2) {
  const pdfMake = await loadPdfMake()
  report = sortedReportByGroup(report)
  const content: Content[] = []
  if (!report.length) content.push({ text: 'Không có dữ liệu phù hợp để xuất.', alignment: 'center', color: `#${MUTED}`, margin: [0, 40, 0, 0] })
  else {
    const layout = await cachedOptimizedLayout(report,date,printMode,tuning,emphasis,pageTarget)
    const cells = optimizedPdfCells(printMode,tuning,layout.autoScale,emphasis)
    const buildOptimizedPanel = (segments: ReportSegment[], previousGroup?: string): Content[] => {
      const body: TableCell[][] = [cells.header()]
      const rowHeights: number[] = []
      segments.forEach(({item,lots,continued,lotRowHeight},segmentIndex)=>{
        // pdfMake mis-sizes rows when several row-span cells need extra height at once, so the
        // group column uses one plain cell per lot row with hidden inner borders to look merged.
        const label = reportGroupLabel(item)
        const runStart = segmentIndex===0||reportGroupLabel(segments[segmentIndex-1].item)!==label
        const runEnd = segmentIndex===segments.length-1||reportGroupLabel(segments[segmentIndex+1].item)!==label
        const groupLabel = !runStart ? '' : segmentIndex===0&&previousGroup===label ? continuedGroupLabel(label) : label
        lots.forEach((lot,lotIndex)=>{
          const first=lotIndex===0
          body.push([
            first?cells.name(item,continued,lots.length):{},
            first?cells.isNew(item,lots.length):{},
            cells.productionDate(item,lot),
            cells.quantity(lot),
            cells.datePercent(item,lot),
            first?cells.note(item,lots.length):{},
            cells.group(first?groupLabel:'',1,[true,runStart&&first,true,runEnd&&lotIndex===lots.length-1],item),
          ])
          rowHeights.push(lotRowHeight ?? 0)
        })
      })
      return [
        cells.title(optimizedTitleParts(report,date)),
        { table: { dontBreakRows:true, widths:cells.widths, heights:(rowIndex:number)=>rowIndex===0?'auto':rowHeights[rowIndex-1], body }, layout:cells.layout, margin:[0,0,0,0] } as Content,
      ]
    }
    layout.pages.forEach((panel, index) => {
      const lastOnPreviousPage=index>0?layout.pages[index-1][layout.pages[index-1].length-1]:undefined
      const previousGroup=lastOnPreviousPage?reportGroupLabel(lastOnPreviousPage.item):undefined
      // The break sits on the panel itself: an empty text node would add a blank line on top.
      content.push({ stack: buildOptimizedPanel(panel,previousGroup), pageBreak: index>0?'before':undefined } as Content)
    })
  }

  const definition: TDocumentDefinitions = {
    info: { title: `Danh sách hàng cận date ${formatDate(date)}`, author: 'Chat Cận Date', subject: `Báo cáo cận date dành cho thủ kho - mục tiêu ${pageTarget} trang` },
    pageSize: 'A4',
    pageOrientation: 'portrait',
    pageMargins: OPTIMIZED_PAGE_MARGINS,
    defaultStyle: PDF_DEFAULT_STYLE,
    footer: (currentPage, pageCount) => ({ text: `Trang ${currentPage}/${pageCount}`, alignment: 'right', color: `#${MUTED}`, fontSize: 7, margin: [0, 2, 10, 0] }),
    content,
  }
  return pdfMake.createPdf(definition).getBlob()
}

export async function exportNearDateReport(rows: ComparedProduct[], date: string, type: 'docx' | 'pdf', products: Product[], printMode: ReportPrintMode = 'monochrome', tuning: ReportTuning = DEFAULT_REPORT_TUNING, emphasis: ReportEmphasis = [], pageTarget: ReportPageTarget = 2, includeAdminNote = false) {
  const report = prepareNearDateReport(rows, products, includeAdminNote)
  const blob = type === 'docx' ? await createNearDateWordBlob(report, date, printMode, tuning, emphasis, pageTarget) : await createNearDatePdfBlob(report, date, printMode, tuning, emphasis, pageTarget)
  triggerDownload(blob, `can-date-${fileDate(date)}.${type}`)
}
