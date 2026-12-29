import { describe, expect, it } from 'vitest'
import { mkdir, writeFile } from 'node:fs/promises'
import { createNearDatePdfBlob, createNearDateWordBlob, estimateOptimizedPageCount, prepareNearDateReport, reportAutoEmphasis, reportEmphasisKey, reportGroupLabel, reportNoteRuns, reportSaleOrders, repeatedSaleOrders } from './reportExport'
import type { NearDateReportProduct } from './reportExport'
import type { ComparedProduct, DateRecord, Product } from '../types'

const product: Product = {
  id: 'sp-1', productCode: 'SP001', productName: 'Product 1', vietnameseName: 'Sản phẩm 1', aliases: [], productGroup: 'ambient', active: true,
  packaging: { type: 'carton-pack', packsPerCarton: 10, note: '' },
}

const current: DateRecord = {
  id: '2026-10-22_sp-1', chatDate: '2026-10-22', productId: 'sp-1', productCode: 'SP001', productName: 'Product 1', vietnameseName: 'Sản phẩm 1',
  isNewDate: true, saleNote: 'Ưu tiên xuất trước', createdBy: 'admin', updatedBy: 'sale',
  lots: [
    { lotId: '1', productionDate: '2026-10-01', quantity: 20, unit: 'gói', quantityBreakdown: { packs: 20 }, datePercent: 40, lotLabel: 'L01' },
    { lotId: '2', productionDate: '2026-10-01', quantity: 1, unit: 'thùng', quantityBreakdown: { cartons: 1 }, datePercent: 40, lotLabel: 'L02' },
    { lotId: '3', productionDate: '2026-10-02', quantity: 5, unit: 'gói', quantityBreakdown: { packs: 5 }, datePercent: 55, lotLabel: 'L03' },
  ],
}

const row: ComparedProduct = {
  key: 'sp-1', productId: 'sp-1', productCode: 'SP001', productName: 'Product 1', vietnameseName: 'Sản phẩm 1', current, lots: [], status: 'current-only',
}

function pdfPageCount(pdf: Buffer) {
  return pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g)?.length ?? 0
}

describe('prepareNearDateReport', () => {
  it('tạo khóa tô đậm riêng cho từng trường và từng lô', () => {
    expect(reportEmphasisKey('SP001','saleNote')).toBe('SP001|saleNote||')
    expect(reportEmphasisKey('SP001','productionDate','2026-10-01',40)).toBe('SP001|productionDate|2026-10-01|40')
    expect(reportEmphasisKey('SP001','datePercent','2026-10-01',40)).not.toBe(reportEmphasisKey('SP001','productionDate','2026-10-01',40))
  })

  it('tự tô đậm theo ghi chú Sale, chỉ tô % của lô được chỉ định', () => {
    const base = { productName:'', vietnameseName:'', packaging:'', productGroup:'', isNewDate:false }
    const lot = (productionDate:string,datePercent:number) => ({ productionDate, datePercent, quantityPacks:1 })
    expect(reportAutoEmphasis([
      { ...base, productCode:'A', saleNote:'BIGC ĐI DATE 52%\nCÒN LẠI ĐI 61', lots:[lot('2026-09-22',52),lot('2026-09-30',61),lot('2026-10-01',70)] },
      { ...base, productCode:'B', saleNote:'ĐI FIFO', lots:[lot('2026-09-22',52)] },
      { ...base, productCode:'C', saleNote:'ĐI FIFO 30G', lots:[lot('2026-09-22',30)] },
    ])).toEqual([
      reportEmphasisKey('A','productName'),
      reportEmphasisKey('A','saleNote'),
      reportEmphasisKey('A','datePercent','2026-09-22',52),
      reportEmphasisKey('A','datePercent','2026-09-30',61),
      reportEmphasisKey('C','saleNote'),
    ])
  })

  it('giữ % date theo từng NSX và ghi chú Sale theo mã', () => {
    const [result] = prepareNearDateReport([row], [product])
    expect(result.saleNote).toBe('Ưu tiên xuất trước')
    expect(result.productGroup).toBe('Hàng thường')
    expect(result.lots).toEqual([
      { productionDate: '2026-10-01', quantityPacks: 30, datePercent: 40 },
      { productionDate: '2026-10-02', quantityPacks: 5, datePercent: 55 },
    ])
    expect(JSON.stringify(result)).not.toContain('L01')
  })

  it('chỉ đưa ghi chú lưu ý vào báo cáo khi admin xuất', () => {
    const withAdminNote = { ...row, current: { ...current, adminNote: '  Kiểm tra lại kệ B  ' } }
    expect(prepareNearDateReport([withAdminNote], [product])[0].adminNote).toBe('')
    expect(prepareNearDateReport([withAdminNote], [product], true)[0].adminNote).toBe('Kiểm tra lại kệ B')
  })

  it('in ghi chú lưu ý in đậm ngay dưới ghi chú Sale', () => {
    const base: NearDateReportProduct = { productCode:'A', productName:'', vietnameseName:'', packaging:'', productGroup:'', isNewDate:false, saleNote:'', lots:[] }
    expect(reportNoteRuns([], { ...base, saleNote:'Ưu tiên', adminNote:'Kiểm tra kệ B' })).toEqual([
      { text:'Ưu tiên', bold:false },
      { text:'\nGhi chú lưu ý: Kiểm tra kệ B', bold:true },
    ])
    expect(reportNoteRuns([], { ...base, adminNote:'Kiểm tra kệ B' })).toEqual([{ text:'Ghi chú lưu ý: Kiểm tra kệ B', bold:true }])
    expect(reportNoteRuns([], { ...base, saleNote:'Ưu tiên' })).toEqual([{ text:'Ưu tiên', bold:false }])
  })

  it('đánh dấu SO trong ghi chú lưu ý, phần chữ còn lại vẫn in đậm', () => {
    const base: NearDateReportProduct = { productCode:'A', productName:'', vietnameseName:'', packaging:'', productGroup:'', isNewDate:false, saleNote:'', lots:[] }
    expect(reportNoteRuns([], { ...base, saleNote:'Ưu tiên', adminNote:'Giữ 6150G77061 + 77067 cho AEON, 2554A0586' })).toEqual([
      { text:'Ưu tiên', bold:false },
      { text:'\nGhi chú lưu ý: Giữ ', bold:true },
      { text:'6150G77061 + 77067', bold:true, saleOrder:true },
      { text:' cho AEON, ', bold:true },
      { text:'2554A0586', bold:true, saleOrder:true },
    ])
  })

  it('cho xuống dòng sau dấu + để không cắt đôi mã SO', () => {
    const base: NearDateReportProduct = { productCode:'A', productName:'', vietnameseName:'', packaging:'', productGroup:'', isNewDate:false, saleNote:'', lots:[] }
    const item = { ...base, saleNote:'ĐI DATE 58\n(6150G77061+6150G77067+74771)\nAEON + BIGC ĐI FIFO' }
    const runs = reportNoteRuns(reportAutoEmphasis([item]), item)
    expect(runs.filter((run) => run.bold).map((run) => run.text)).toEqual(['ĐI DATE 58', '6150G77061+\u200B6150G77067+\u200B74771'])
    expect(runs.filter((run) => run.saleOrder).map((run) => run.text)).toEqual(['6150G77061+\u200B6150G77067+\u200B74771'])
    expect(runs.map((run) => run.text).join('').replaceAll('\u200B', '')).toBe(item.saleNote)
  })

  it('lấy SO theo thứ tự in, viết đủ, giữ SO trùng và chỉ ra SO lặp lại', () => {
    const base: NearDateReportProduct = { productCode:'A', productName:'', vietnameseName:'', packaging:'', productGroup:'Hàng thường', isNewDate:false, saleNote:'', lots:[] }
    const saleOrders = reportSaleOrders([
      { ...base, productCode:'A', saleNote:'BHX 6150G74766+74771+74771 ĐI FIFO' },
      { ...base, productCode:'B', saleNote:'ĐI FIFO', adminNote:'6150G99999' },
      { ...base, productCode:'C', productGroup:'Hàng đông lạnh', saleNote:'2554A0586 + 6150G74771 ĐI DATE 60' },
    ])
    expect(saleOrders).toEqual(['2554A0586', '6150G74771', '6150G74766', '6150G74771', '6150G74771', '6150G99999'])
    expect(repeatedSaleOrders(saleOrders)).toEqual([{ saleOrder:'6150G74771', count:3 }])
    expect(repeatedSaleOrders(['2554A0586', '6150G74766'])).toEqual([])
  })

  it('tạo được Word và PDF có ghi chú lưu ý và SO', async () => {
    const report = prepareNearDateReport([{ ...row, current: { ...current, saleNote: 'ĐI DATE 58\n(6150G77061+74771)', adminNote: 'Dòng 1\nDòng 2' } }], [product], true)
    const files = await Promise.all([
      createNearDateWordBlob(report, '2026-10-22', 'monochrome', undefined, reportAutoEmphasis(report)),
      createNearDatePdfBlob(report, '2026-10-22', 'color', undefined, reportAutoEmphasis(report)),
    ])
    files.forEach((file) => expect(file.size).toBeGreaterThan(5_000))
  }, 20_000)

  it('xếp mã ẩn với Sale thành nhóm riêng ở cuối phiếu', () => {
    const hiddenRow = { ...row, key:'hidden', productId:'sp-2', productCode:'SP002', current: { ...current, id:'h', productId:'sp-2', productCode:'SP002', hiddenFromSale:true } }
    const report = prepareNearDateReport([hiddenRow, row], [product, { ...product, id:'sp-2', productCode:'SP002' }])
    expect(report.map((item) => item.productCode)).toEqual(['SP001','SP002'])
    expect(report[1].hiddenFromSale).toBe(true)
    expect(reportGroupLabel(report[0])).toBe('Hàng thường')
    expect(reportGroupLabel(report[1])).toBe('ẨN VỚI SALE\nHàng thường')
  })

  it('tạo được Word và PDF có mã ẩn với Sale', async () => {
    const report = prepareNearDateReport([row, { ...row, key:'hidden', current: { ...current, hiddenFromSale:true } }], [product])
    const files = await Promise.all([
      createNearDateWordBlob(report, '2026-10-22', 'color'),
      createNearDatePdfBlob(report, '2026-10-22', 'monochrome'),
    ])
    files.forEach((file) => expect(file.size).toBeGreaterThan(5_000))
  }, 20_000)

  it('chuyển trạng thái kho ngoài sang báo cáo mà không đổi nhóm trên phiếu', () => {
    const [item] = prepareNearDateReport([{ ...row, current: { ...current, outsideWarehouse:true } }], [product])
    expect(item.outsideWarehouse).toBe(true)
    expect(reportGroupLabel(item)).toBe('Hàng thường')
  })

  it('mã chỉ hộp giữ đơn vị hộp và tạo được Word, PDF', async () => {
    const boxOnly: Product = { ...product, packaging: { type:'box-only', note:'' } }
    const lots = [1, 2].map((quantity) => ({ lotId:String(quantity), productionDate:'2026-10-01', quantity, unit:'hộp', quantityBreakdown:{ boxes:quantity }, datePercent:40, lotLabel:`L${quantity}` }))
    const report = prepareNearDateReport([{ ...row, current: { ...current, lots } }], [boxOnly])
    expect(report[0].lots).toEqual([{ productionDate:'2026-10-01', quantityPacks:null, datePercent:40, wholeQuantity:{ value:3, unit:'hộp' } }])
    const files = await Promise.all([createNearDateWordBlob(report,'2026-10-22'), createNearDatePdfBlob(report,'2026-10-22')])
    files.forEach((file) => expect(file.size).toBeGreaterThan(5_000))
  }, 20_000)

  it('không xuất mã chỉ có ở ngày so sánh', () => {
    expect(prepareNearDateReport([{ ...row, current: undefined }], [product])).toEqual([])
  })

  it('tự gom sản phẩm theo nhóm và giữ thứ tự bên trong từng nhóm', () => {
    const groups = [
      { id:'ambient', productGroup:'ambient', productCode:'A01' },
      { id:'chilled-1', productGroup:'chilled', productCode:'C01' },
      { id:'frozen', productGroup:'frozen', productCode:'F01' },
      { id:'chilled-2', productGroup:'chilled', productCode:'C02' },
    ] as const
    const products = groups.map((item)=>({ ...product, ...item })) as Product[]
    const rows = groups.map((item,index)=>({
      ...row,
      key:item.id,
      productId:item.id,
      productCode:item.productCode,
      current:{...current,id:`record-${index}`,productId:item.id,productCode:item.productCode},
    }))
    const grouped = prepareNearDateReport(rows,products)
    expect(grouped.map((item)=>item.productCode)).toEqual(['F01','C01','C02','A01'])
  })

  it('tạo được Word và PDF ở cả bản trắng đen và bản màu', async () => {
    const report = prepareNearDateReport([row], [product])
    const [wordMonochrome, pdfMonochrome, wordColor, pdfColor] = await Promise.all([
      createNearDateWordBlob(report, '2026-10-22'),
      createNearDatePdfBlob(report, '2026-10-22'),
      createNearDateWordBlob(report, '2026-10-22', 'color'),
      createNearDatePdfBlob(report, '2026-10-22', 'color'),
    ])
    for (const word of [wordMonochrome, wordColor]) {
      expect(word.type).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      expect(word.size).toBeGreaterThan(5_000)
    }
    for (const pdf of [pdfMonochrome, pdfColor]) {
      expect(pdf.type).toBe('application/pdf')
      expect(pdf.size).toBeGreaterThan(5_000)
    }
  }, 20_000)

  it('tạo mẫu nhiều trang để kiểm tra bố cục', async () => {
    const fixtureCount = Number(process.env.REPORT_QA_COUNT ?? (process.env.REPORT_QA_LARGE ? 40 : 12))
    const report: NearDateReportProduct[] = Array.from({ length: fixtureCount }, (_, productIndex) => ({
      productCode: `SP${String(productIndex + 1).padStart(3, '0')}`,
      productName: `Chilled sausage product with a long warehouse name ${productIndex + 1}`,
      vietnameseName: `Xúc xích tiệt trùng vị đặc biệt dành cho hệ thống kho số ${productIndex + 1}`,
      packaging: '1 hộp = 4 túi · 1 túi = 8 gói',
      productGroup: productIndex % 2 === 0 ? 'Hàng chill' : 'Hàng đông lạnh',
      saleNote: productIndex % 3 === 0 ? 'Ưu tiên xuất trước cho cửa hàng trung tâm. Kiểm tra đủ số lượng theo từng ngày sản xuất và thực hiện đúng hướng dẫn điều chuyển của Sale trong hôm nay.' : '',
      isNewDate: productIndex % 2 === 0,
      lots: Array.from({ length: productIndex % 3 === 0 ? 1 : 2 }, (_, lotIndex) => ({
        productionDate: `2026-10-${String(lotIndex + 1).padStart(2, '0')}`,
        quantityPacks: (productIndex + 1) * (lotIndex + 1) * 8,
        datePercent: 25 + lotIndex * 13,
      })),
    }))
    const sampleEmphasis = [
      reportEmphasisKey('SP001','productName'),
      reportEmphasisKey('SP001','saleNote'),
      reportEmphasisKey('SP001','datePercent','2026-10-01',25),
    ]
    const [wordAuto, pdfAuto, pdfAiEmphasis, pdfThreePageTarget] = await Promise.all([
      createNearDateWordBlob(report, '2026-10-22'),
      createNearDatePdfBlob(report, '2026-10-22'),
      createNearDatePdfBlob(report, '2026-10-22', 'monochrome', undefined, sampleEmphasis),
      createNearDatePdfBlob(report, '2026-10-22', 'monochrome', undefined, [], 3),
    ])
    const defaultPageCount = await estimateOptimizedPageCount(report, '2026-10-22')
    if (fixtureCount <= 40) expect(defaultPageCount).toBeLessThanOrEqual(2)
    expect(pdfPageCount(Buffer.from(await pdfAuto.arrayBuffer()))).toBe(defaultPageCount)
    expect(pdfPageCount(Buffer.from(await pdfThreePageTarget.arrayBuffer()))).toBe(await estimateOptimizedPageCount(report,'2026-10-22','monochrome',undefined,[],3))
    expect(await estimateOptimizedPageCount(report.slice(0,1),'2026-10-22')).toBe(1)
    if (fixtureCount <= 40) expect(await estimateOptimizedPageCount(report,'2026-10-22','monochrome',undefined,[],3)).toBeLessThanOrEqual(3)
    expect(await estimateOptimizedPageCount(report,'2026-10-22','monochrome',{densityLevel:-2,fontLevel:-1})).toBeLessThanOrEqual(await estimateOptimizedPageCount(report,'2026-10-22','monochrome',{densityLevel:2,fontLevel:2}))
    if (fixtureCount >= 40) {
      const oversizedReport = [...report, ...report.map((item) => ({ ...item, productCode: `${item.productCode}-B` }))]
      expect(await estimateOptimizedPageCount(oversizedReport, '2026-10-22')).toBeGreaterThan(defaultPageCount)
    }
    expect(wordAuto.size).toBeGreaterThan(10_000)
    expect(pdfAuto.size).toBeGreaterThan(10_000)
    expect(pdfAiEmphasis.size).toBeGreaterThan(10_000)
    expect(pdfThreePageTarget.size).toBeGreaterThan(10_000)
    const output = process.env.REPORT_QA_OUTPUT
    if (output) {
      await mkdir(output, { recursive: true })
      await Promise.all([
        writeFile(`${output}/can-date-toi-uu-tu-dong.docx`, Buffer.from(await wordAuto.arrayBuffer())),
        writeFile(`${output}/can-date-toi-uu-tu-dong.pdf`, Buffer.from(await pdfAuto.arrayBuffer())),
        writeFile(`${output}/can-date-ai-to-dam.pdf`, Buffer.from(await pdfAiEmphasis.arrayBuffer())),
        writeFile(`${output}/can-date-muc-tieu-3-trang.pdf`, Buffer.from(await pdfThreePageTarget.arrayBuffer())),
      ])
    }
  }, 20_000)
})

describe('chia trang bố cục tối ưu', () => {
  // Generates mixed data: long unbreakable links, multi-line notes, bold notes, 8+ lots.
  function randomReport(seed: number) {
    const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
    const notes = ['OK', 'Ưu tiên\n\nxuất trước\n', 'Xuất CH A 5g\nXuất CH B 7g\nXuất CH C 9g\nGiữ lại 3g\nBáo sale', 'Lô 01/10 xuất cho CH Nguyễn Trãi 50 gói, CH Lê Lợi 30 gói, CH Hai Bà Trưng 20 gói; lô 02/10 giữ lại kho chờ sale báo. Không xuất lẻ dưới 5 gói. Báo lại sale trước 15h. Lô 03/10 chuyển CH Quận 7 toàn bộ, chụp ảnh gửi nhóm.', 'https://zalo.me/g/abcdefghijklmnopqrstuvwxyz0123456789abcdefghijk']
    const count = 5 + Math.floor(random() * 45)
    const report: NearDateReportProduct[] = Array.from({ length: count }, (_, index) => ({
      productCode: `SP${index}`, productName: `P${index}`, vietnameseName: `Xúc xích ${index}${random() < 0.5 ? ' vị đặc biệt dành cho hệ thống kho lạnh trung tâm phía Nam loại lớn' : ''}`,
      packaging: '', productGroup: ['Hàng đông lạnh', 'Hàng chill', 'Hàng thường', 'Xúc xích tiệt trùng'][Math.floor(random() * 4)], saleNote: random() < 0.6 ? notes[Math.floor(random() * 5)] : '',
      isNewDate: random() < 0.5,
      lots: Array.from({ length: Math.floor(random() * (random() < 0.15 ? 14 : 4)) }, (_, lotIndex) => ({ productionDate: `2026-10-${String(lotIndex + 1).padStart(2, '0')}`, quantityPacks: random() < 0.1 ? null : 100 * lotIndex + 5, datePercent: 30 + lotIndex })),
    }))
    const tuning = { densityLevel: Math.floor(random() * 5) - 2, fontLevel: Math.floor(random() * 4) - 1 }
    const printMode = random() < 0.5 ? 'monochrome' as const : 'color' as const
    const emphasis = report.filter(() => random() < 0.3).flatMap((item) => [reportEmphasisKey(item.productCode, 'saleNote'), reportEmphasisKey(item.productCode, 'productName')])
    return { report, tuning, printMode, emphasis }
  }

  it('không đẩy dòng cuối của trang sang một trang gần trống khi có ghi chú Sale', async () => {
    // These seeds used to render one more page than estimated: a long link in a note gave the
    // note column a different width when measuring than when drawing.
    for (const seed of [3, 15, 25, 28].map((value) => value * 13 + 5)) {
      const { report, tuning, printMode, emphasis } = randomReport(seed)
      const estimated = await estimateOptimizedPageCount(report, '2026-10-22', printMode, tuning, emphasis, 3)
      const pdf = await createNearDatePdfBlob(report, '2026-10-22', printMode, tuning, emphasis, 3)
      expect(pdfPageCount(Buffer.from(await pdf.arrayBuffer())), `seed ${seed}`).toBe(estimated)
    }
  }, 120_000)
})
