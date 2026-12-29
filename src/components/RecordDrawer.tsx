import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Copy, EyeOff, Plus, Save, Trash2, Warehouse, X } from 'lucide-react'
import { lotWarnings } from '../domain/lotWarnings'
import { validateLots } from '../domain/validation'
import { formatDate } from '../lib/date'
import { OUTSIDE_WAREHOUSE_LABEL, PRODUCT_GROUP_LABELS, breakdownQuantity, lotEntryUnits, lotQuantity, lotsTotal as sumLots, lotsTotalText, packagingSummary, quantityBreakdownFromLot, storedUnits } from '../domain/product'
import { ESTIMATE_MAX_PERCENT, REFERENCE_TOLERANCE, estimateShelfLifeDays, formatReferencePercent, referenceDatePercent, referenceDeviation } from '../domain/shelfLife'
import { deleteDateRecord, saveDateRecord, updateProductShelfLife } from '../services/firestore'
import { LotWarningNotes } from './LotWarningNotes'
import { DateInput } from './DateInput'
import { HIDDEN_FROM_SALE_LABEL } from '../domain/saleVisibility'
import type { DateRecord, Lot, Product, QuantityBreakdown, QuantityUnitKey } from '../types'

/**
 * One hint under a lot's % date. With a shelf life: the reference % (red at 0 or below) and a warning when the entered % is more than 3 points off.
 * Without one: the shelf life worked back from the entered %, with a button for admins to save it on the product.
 * `checked` is the lot as of the last blur, so typing the 6 of 68 does not flash a warning or a wild estimate.
 */
function ShelfLifeHint({ lot, checked, chatDate, product, canEditProduct, notify }: { lot: Lot; checked?: Lot; chatDate: string; product: Product; canEditProduct: boolean; notify: (message: string, error?: boolean) => void }) {
  const [saving, setSaving] = useState(false)
  if (product.shelfLifeDays) {
    const reference = referenceDatePercent(lot.productionDate, chatDate, product.shelfLifeDays)
    if (reference === null) return null
    const checkedReference = checked ? referenceDatePercent(checked.productionDate, chatDate, product.shelfLifeDays) : null
    const deviation = checked ? referenceDeviation(checked.datePercent, checkedReference) : null
    return <>
      <p className={`mt-2 rounded-md px-2 py-1 text-xs ${reference<=0?'border border-rose-300 bg-rose-100 font-extrabold text-rose-700':'bg-slate-100 font-semibold text-slate-600'}`} title={`(HSD ${product.shelfLifeDays} − số ngày từ NSX đến ngày chát − 2) / HSD`}>Tham khảo: {formatReferencePercent(reference)}%</p>
      {deviation!==null&&<p className="mt-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800">⚠ Lệch {formatReferencePercent(deviation)} điểm (quá {REFERENCE_TOLERANCE}) so với % đã nhập. Nhập sai, hoặc HSD {product.shelfLifeDays} ngày của mã chưa đúng?</p>}
    </>
  }
  if (!lot.productionDate) return null
  if (!checked || !Number.isFinite(checked.datePercent)) return <p className="mt-2 text-[11px] text-slate-400">Chưa khai báo HSD. Nhập % date để ước tính HSD.</p>
  if (checked.datePercent > ESTIMATE_MAX_PERCENT) return <p className="mt-2 text-[11px] text-slate-400">Hàng còn mới (trên {ESTIMATE_MAX_PERCENT}%), chưa đủ chính xác để ước tính HSD.</p>
  const estimate = estimateShelfLifeDays(checked.productionDate, chatDate, checked.datePercent)
  if (estimate === null) return null
  async function saveEstimate(days: number) {
    if (!confirm(`Lưu HSD ${days} ngày cho mã ${product.productCode}?`)) return
    setSaving(true)
    try { await updateProductShelfLife(product.id, days); notify(`Đã lưu HSD ${days} ngày cho ${product.productCode}.`) }
    catch { notify('Không thể lưu HSD cho mã này.', true) }
    finally { setSaving(false) }
  }
  return <div className="mt-2 rounded-md border border-sky-200 bg-sky-50 px-2 py-1.5 text-xs text-sky-900" title="(số ngày từ NSX đến ngày chát + 2) / (1 − % date / 100)">
    <p className="font-semibold">HSD ước tính ≈ {estimate} ngày</p>
    {canEditProduct&&<button type="button" className="mt-1 font-bold text-sky-700 underline underline-offset-2 disabled:opacity-50" disabled={saving} onClick={()=>void saveEstimate(estimate)}>{saving?'Đang lưu…':'Lưu làm HSD'}</button>}
  </div>
}

const newLot = (product: Product): Lot => ({ lotId: crypto.randomUUID(), productionDate: '', quantity: 0, unit: storedUnits(product)[0], quantityBreakdown: {}, datePercent: Number.NaN, lotLabel: '' })
const filledUnits = (breakdown: QuantityBreakdown) => Object.fromEntries(Object.entries(breakdown).filter(([, value]) => value)) as QuantityBreakdown
/** A saved lot ready to edit, with its quantity in the unit the product is counted in today. */
function editableLot(lot: Lot, product: Product): Lot {
  const quantityBreakdown = filledUnits(quantityBreakdownFromLot(lot))
  const quantity = breakdownQuantity(quantityBreakdown, product)
  return { ...lot, quantity: quantity?.value ?? lot.quantity, unit: quantity?.unit ?? lot.unit, quantityBreakdown }
}

export function RecordDrawer({ product, chatDate, current, previous, previousDate, canViewPreviousInline, history, startWithNewLot = false, canEditProduct = false, userId, onClose, notify }: { product: Product; chatDate: string; current?: DateRecord; previous?: DateRecord; previousDate: string; canViewPreviousInline: boolean; canEditProduct?: boolean; history: DateRecord[]; startWithNewLot?: boolean; userId: string; onClose: () => void; notify: (message: string, error?: boolean) => void }) {
  const [lots, setLots] = useState<Lot[]>(()=>{
    const existingLots = current?.lots.map((lot)=>editableLot(lot,product)) ?? []
    return existingLots.length ? [...existingLots, ...(startWithNewLot ? [newLot(product)] : [])] : [newLot(product)]
  })
  // Checked when a field loses focus, so typing the 8 of 86 does not flash a warning.
  const [checkedLots, setCheckedLots] = useState(lots)
  const [isNewDate, setIsNewDate] = useState<boolean | null>(current ? current.isNewDate : null)
  const [hiddenFromSale, setHiddenFromSale] = useState(Boolean(current?.hiddenFromSale))
  const [outsideWarehouse, setOutsideWarehouse] = useState(Boolean(current?.outsideWarehouse))
  // Oldest production date first, so the reference lots read in the same order they are shipped.
  const previousLotsByDate = useMemo(()=>[...(previous?.lots ?? [])].sort((a,b)=>a.productionDate.localeCompare(b.productionDate)),[previous])
  const warnings = useMemo(()=>lotWarnings({ chatDate, lots:checkedLots, isNewDate, history, product }),[chatDate,checkedLots,isNewDate,history,product])
  const lotsTotal = useMemo(()=>sumLots(lots,product),[lots,product])
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [dirty, setDirty] = useState(startWithNewLot)
  const expectedUpdatedAt = current?.updatedAt?.toDate?.().toISOString()
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault() }
    window.addEventListener('beforeunload', beforeUnload); return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [dirty])
  const close = () => { if (!dirty || confirm('Dữ liệu chưa lưu sẽ bị mất. Đóng vùng nhập?')) onClose() }
  useEffect(()=>{const onKeyDown=(event:KeyboardEvent)=>{if(event.key==='Escape'&&(!dirty||confirm('Dữ liệu chưa lưu sẽ bị mất. Đóng vùng nhập?')))onClose()};window.addEventListener('keydown',onKeyDown);return()=>window.removeEventListener('keydown',onKeyDown)},[dirty,onClose])
  const duplicateDates = useMemo(()=>new Set(lots.filter((lot,i)=>lots.some((other,j)=>j!==i&&other.productionDate===lot.productionDate)).map(l=>l.productionDate)),[lots])
  const update = (index: number, patch: Partial<Lot>) => { setLots(lots.map((lot,i)=>i===index?{...lot,...patch}:lot)); setDirty(true) }
  const updateQuantity = (index: number, key: QuantityUnitKey, value: number) => {
    const quantityBreakdown = { ...quantityBreakdownFromLot(lots[index]), [key]:value }
    const quantity = breakdownQuantity(quantityBreakdown,product)
    update(index,{ quantityBreakdown, quantity:quantity?.value??Number.NaN, unit:quantity?.unit??storedUnits(product)[0] })
  }
  const copyPreviousLot = (sourceLot: Lot, index: number) => {
    // % date changes daily, so it is left blank to force a fresh value.
    const copiedLot = { ...editableLot(sourceLot,product), lotId:crypto.randomUUID(), datePercent:Number.NaN }
    const firstLot = lots[0]
    const firstLotIsBlank = lots.length===1 && !firstLot.productionDate && !firstLot.lotLabel && !Number.isFinite(firstLot.datePercent) && Object.values(quantityBreakdownFromLot(firstLot)).every((value)=>!value)
    const nextLots = firstLotIsBlank?[copiedLot]:[...lots,copiedLot]
    setLots(nextLots)
    setCheckedLots(nextLots)
    setErrors([])
    setDirty(true)
    notify(`Đã sao chép lô ${index+1} của ngày ${formatDate(previousDate)}. Hãy nhập % date mới.`)
  }
  async function save(force = false) {
    const validation = validateLots(lots, storedUnits(product))
    if (isNewDate === null) validation.unshift('Vui lòng chọn trạng thái Có mới hoặc Không có mới.')
    setErrors(validation)
    if (isNewDate === null || validation.length) return
    setBusy(true)
    const id = `${chatDate}_${product.id}`
    const record = { id, chatDate, productId: product.id, productCode: product.productCode, productName: product.productName, vietnameseName: product.vietnameseName, isNewDate, priorityOrder: current?.priorityOrder, saleNote: current?.saleNote ?? '', adminNote: current?.adminNote ?? '', hiddenFromSale, outsideWarehouse, saleWorkflow: current?.saleWorkflow ?? { status:'pending' as const, priority:'normal' as const }, lots, createdBy: current?.createdBy ?? userId, updatedBy: userId }
    try { await saveDateRecord({ record, expectedUpdatedAt, force }); setDirty(false); notify('Firestore đã xác nhận lưu dữ liệu.'); onClose() }
    catch (error) {
      if (error instanceof Error && error.message === 'CONFLICT') {
        if (confirm('Bản ghi đã được người khác cập nhật. Tải lại trang để xem dữ liệu mới. Bạn vẫn muốn ghi đè?')) await save(true)
      } else notify('Không thể lưu dữ liệu vào Firestore.', true)
    } finally { setBusy(false) }
  }
  return <div className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-[2px]" role="dialog" aria-modal="true">
    <aside className="ml-auto flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
      <header className="border-b bg-brand-900 px-4 py-4 text-white sm:px-6 sm:py-5"><div className="flex items-start justify-between"><div><p className="text-xs font-semibold uppercase tracking-widest text-teal-200">{current?'Chỉnh sửa dữ liệu':'Nhập nhanh'}</p><h2 className="mt-1 text-2xl font-bold">{product.productCode}</h2><p className="text-sm text-teal-50/80">{product.vietnameseName||product.productName||'Chưa bổ sung tên'} · Ngày chát {formatDate(chatDate)}</p></div><button className="icon-btn border-white/20 bg-white/10 text-white hover:bg-white/20" onClick={close} aria-label="Đóng"><X/></button></div></header>
      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <section className="mb-5 grid grid-cols-[1fr_2fr] gap-3 rounded-xl border bg-slate-50 p-4"><div><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Nhóm hàng</p><p className="mt-1 font-semibold">{PRODUCT_GROUP_LABELS[product.productGroup]}</p><p className="text-xs text-slate-500">HSD: {product.shelfLifeDays?`${product.shelfLifeDays} ngày`:'chưa khai báo'}</p></div><div><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Quy cách</p><p className="mt-1 font-semibold text-brand-700">{packagingSummary(product)}</p>{product.packaging.note&&product.packaging.type!=='carton-only'&&<p className="text-xs text-slate-500">{product.packaging.note}</p>}</div></section>
        <fieldset className={`mb-6 rounded-xl border-2 p-4 ${isNewDate===null?'border-amber-300 bg-amber-50':'border-blue-300 bg-blue-50'}`}>
          <legend className="px-1 text-sm font-bold text-slate-800">Trạng thái có mới *</legend>
          <div className="mt-1 grid grid-cols-2 gap-3">
            <label className={`flex cursor-pointer items-center gap-3 rounded-lg border-2 px-4 py-3 ${isNewDate===true?'border-blue-600 bg-white text-blue-800':'border-slate-200 bg-white text-slate-700'}`}><input className="h-5 w-5 accent-blue-600" type="radio" name="is-new-date" checked={isNewDate===true} onChange={()=>{setIsNewDate(true);setDirty(true)}}/><strong>CÓ MỚI</strong></label>
            <label className={`flex cursor-pointer items-center gap-3 rounded-lg border-2 px-4 py-3 ${isNewDate===false?'border-blue-600 bg-white text-blue-800':'border-slate-200 bg-white text-slate-700'}`}><input className="h-5 w-5 accent-blue-600" type="radio" name="is-new-date" checked={isNewDate===false} onChange={()=>{setIsNewDate(false);setDirty(true)}}/><strong>KHÔNG CÓ MỚI</strong></label>
          </div>
          <p className={`mt-2 text-xs ${isNewDate===null?'font-semibold text-amber-800':'text-slate-500'}`}>{isNewDate===null?'Chưa chọn trạng thái. Bạn phải chọn một mục trước khi lưu.':'Trạng thái do người nhập chủ động chọn, độc lập với phát hiện lô mới.'}</p>
        </fieldset>
        <label className={`mb-6 flex cursor-pointer items-start gap-3 rounded-xl border-2 p-4 transition ${outsideWarehouse?'border-orange-500 bg-orange-50':'border-slate-200 bg-white'}`}>
          <input className="mt-0.5 h-5 w-5 shrink-0 accent-orange-600" type="checkbox" checked={outsideWarehouse} onChange={(event)=>{setOutsideWarehouse(event.target.checked);setDirty(true)}}/>
          <span><span className={`flex items-center gap-1.5 text-sm font-bold ${outsideWarehouse?'text-orange-900':'text-slate-800'}`}><Warehouse className="shrink-0" size={17}/>Kho ngoài có cận date</span><span className="mt-0.5 block text-xs text-slate-600">{outsideWarehouse?`Bảng hiện nhãn "${OUTSIDE_WAREHOUSE_LABEL}" ở mã này${hiddenFromSale?' (Sale không thấy vì mã đang ẩn với Sale)':', Sale cũng thấy'}. Excel có ghi, phiếu Word và PDF không ghi.`:'Tích vào nếu mã này còn hàng cận date ở kho ngoài.'}</span></span>
        </label>
        <label className={`mb-6 flex cursor-pointer items-center justify-between gap-4 rounded-xl border-2 p-4 transition ${hiddenFromSale?'border-violet-500 bg-violet-50':'border-slate-200 bg-white'}`}>
          <span className="flex items-start gap-3"><EyeOff className={`mt-0.5 shrink-0 ${hiddenFromSale?'text-violet-700':'text-slate-400'}`} size={20}/><span><span className={`block text-sm font-bold ${hiddenFromSale?'text-violet-900':'text-slate-800'}`}>Ẩn với Sale {hiddenFromSale&&<span className="ml-1 rounded bg-violet-600 px-1.5 py-0.5 text-[10px] text-white">{HIDDEN_FROM_SALE_LABEL}</span>}</span><span className="mt-0.5 block text-xs text-slate-600">{hiddenFromSale?'Tài khoản Sale không thấy mã này. Admin và người xem vẫn thấy trên bảng (tô tím); phiếu in vẫn có, xếp riêng ở cuối và tô nổi bật.':'Đang tắt: Sale thấy mã này như bình thường.'}</span></span></span>
          <input className="peer sr-only" type="checkbox" role="switch" checked={hiddenFromSale} onChange={(event)=>{setHiddenFromSale(event.target.checked);setDirty(true)}}/>
          <span aria-hidden="true" className={`relative h-7 w-12 shrink-0 rounded-full transition peer-focus-visible:ring-2 peer-focus-visible:ring-violet-500 peer-focus-visible:ring-offset-2 ${hiddenFromSale?'bg-violet-600':'bg-slate-300'}`}><span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${hiddenFromSale?'left-6':'left-1'}`}/></span>
        </label>
        <div className="space-y-4" onBlur={()=>setCheckedLots(lots)}>{lots.map((lot,index)=>{const breakdown=quantityBreakdownFromLot(lot);const total=breakdownQuantity(breakdown,product);const quantityUnits=lotEntryUnits(product,breakdown);const wholeUnit=storedUnits(product).length>1?storedUnits(product)[0]:'';return <section key={lot.lotId} className="rounded-xl border bg-white p-4 shadow-sm"><div className="mb-3 flex items-center justify-between"><h3 className="font-bold">Lô {index+1}</h3><button className="icon-btn text-rose-600" disabled={lots.length===1} onClick={()=>{if(confirm('Xóa lô này khỏi bản nhập?')){const nextLots=lots.filter((_,i)=>i!==index);setLots(nextLots);setCheckedLots(nextLots);setDirty(true)}}}><Trash2 size={17}/></button></div><div className="grid grid-cols-2 gap-3 md:grid-cols-4"><div><label className="label">Ngày sản xuất *</label><DateInput value={lot.productionDate} ariaLabel={`Ngày sản xuất lô ${index+1}`} onChange={(productionDate)=>update(index,{productionDate})}/></div><div className="col-span-2"><label className="label">Số lượng theo từng đơn vị</label><div className={`grid gap-2 ${quantityUnits.length>=3?'grid-cols-3':quantityUnits.length===2?'grid-cols-2':'grid-cols-1'}`}>{quantityUnits.map((unit)=><div key={unit.key}><span className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">{unit.label}</span><input className="input" type="number" min="0" step="any" value={breakdown[unit.key]??0} onChange={(event)=>updateQuantity(index,unit.key,Number(event.target.value))}/></div>)}</div><p className={`mt-2 rounded-md px-2 py-1 text-xs font-bold ${total===null?'bg-rose-50 text-rose-700':'bg-brand-50 text-brand-800'}`}>{total===null?(wholeUnit?`Mã này không quy đổi ra gói: mỗi lô chỉ nhập một đơn vị (${wholeUnit} hoặc gói).`:'Chưa thể quy đổi: hãy bổ sung đầy đủ quy cách sản phẩm.'):`${wholeUnit?'Số lượng':'Tổng quy đổi'}: ${total.value} ${total.unit}`}</p></div><div><label className="label">% date *</label><input className="input" type="number" min="0" max="100" step="any" required value={Number.isFinite(lot.datePercent)?lot.datePercent:''} onChange={(e)=>update(index,{datePercent:e.target.value===''?Number.NaN:Number(e.target.value)})} placeholder="Bắt buộc"/><ShelfLifeHint lot={lot} checked={checkedLots.find((item)=>item.lotId===lot.lotId)} chatDate={chatDate} product={product} canEditProduct={canEditProduct} notify={notify}/></div></div><div className="mt-3"><label className="label">Mã lô / ghi chú {duplicateDates.has(lot.productionDate)&&<span className="text-amber-700">(bắt buộc vì trùng ngày)</span>}</label><input className="input" value={lot.lotLabel} onChange={(e)=>update(index,{lotLabel:e.target.value})} placeholder="Ví dụ: L01, kệ A…"/></div><LotWarningNotes className="mt-3" warnings={warnings.filter((warning)=>warning.lotId===lot.lotId)}/></section>})}</div>
        <button className="btn-secondary mt-4" onClick={()=>{setLots([...lots,newLot(product)]);setDirty(true)}}><Plus size={17}/>Thêm lô</button>
        {canViewPreviousInline&&<section className="mt-5 rounded-xl border-2 border-amber-300 bg-amber-50 p-4 shadow-sm"><div className="flex items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-amber-800">Dữ liệu ngày gần nhất · {formatDate(previousDate)}</p><p className="mt-0.5 text-[11px] text-amber-700">Chỉ tài khoản admin nhìn thấy phần tham chiếu này.</p></div><span className="badge bg-amber-200 text-amber-900">ADMIN</span></div>{previous?<><div className="mt-3 flex items-center justify-between gap-3 rounded-lg border-2 border-blue-300 bg-blue-50 px-3 py-3"><p className="text-[11px] font-bold uppercase tracking-wide text-blue-800">Trạng thái có mới ngày này</p><span className={previous.isNewDate?'badge badge-blue':'badge'}>{previous.isNewDate?'CÓ MỚI':'KHÔNG CÓ MỚI'}</span></div><div className="mt-3 rounded-lg border-2 border-violet-300 bg-violet-50 px-3 py-3"><p className="text-[11px] font-bold uppercase tracking-wide text-violet-800">Ghi chú Sale cho cả mã</p><p className="mt-1 whitespace-pre-wrap text-sm font-semibold text-violet-950">{previous.saleNote?.trim()||'Chưa có ghi chú Sale.'}</p></div>{previous.adminNote?.trim()&&<div className="mt-3 rounded-lg border-2 border-rose-300 bg-rose-50 px-3 py-3"><p className="text-[11px] font-bold uppercase tracking-wide text-rose-800">Ghi chú lưu ý (Admin)</p><p className="mt-1 whitespace-pre-wrap text-sm font-bold text-rose-950">{previous.adminNote.trim()}</p></div>}<div className="mt-3 space-y-2">{previousLotsByDate.map((lot,index)=><div key={lot.lotId} className="grid grid-cols-[auto_1fr_auto_auto_auto] items-center gap-3 rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs"><strong className="text-amber-900">Lô {index+1}</strong><span>NSX <strong>{formatDate(lot.productionDate)}</strong></span><span><strong>{lotQuantity(lot,product)?.value??'—'}</strong> {lotQuantity(lot,product)?.unit}</span><span><strong>{lot.datePercent}%</strong> date</span><button className="btn-secondary h-8 border-amber-300 px-2 text-amber-900" type="button" onClick={()=>copyPreviousLot(lot,index)}><Copy size={13}/>Chép lô</button>{lot.lotLabel&&<span className="col-span-5 text-slate-500">Mã lô/Ghi chú: {lot.lotLabel}</span>}</div>)}</div></>:<p className="mt-3 rounded-lg border border-dashed border-amber-300 bg-white/70 px-3 py-4 text-center text-sm text-amber-800">Ngày này chưa ghi nhận mã sản phẩm này.</p>}</section>}
        {errors.length>0&&<div className="notice notice-error mt-5"><div className="flex items-center gap-2 font-bold"><AlertTriangle size={17}/>Kiểm tra dữ liệu</div><ul className="mt-1 list-disc pl-5">{errors.map(e=><li key={e}>{e}</li>)}</ul></div>}
        {current?.updatedAt&&<p className="mt-5 text-xs text-slate-500">Cập nhật gần nhất: {current.updatedAt.toDate().toLocaleString('vi-VN')} · {current.updatedBy}</p>}
      </div>
      <div className={`flex flex-wrap items-baseline justify-between gap-x-4 border-t px-6 py-2.5 ${lotsTotal.unconverted?'bg-amber-50 text-amber-900':'bg-brand-50 text-brand-900'}`}><p className="text-sm font-semibold">Tổng số lượng cận date · {lots.length} lô</p><p className="text-lg font-extrabold" aria-live="polite">{lotsTotalText(lotsTotal)}</p></div>
      <footer className="flex items-center justify-between border-t bg-slate-50 px-6 py-4"><div>{current&&<button className="btn-danger" onClick={async()=>{if(confirm(`Xóa dữ liệu ${product.productCode} ngày ${formatDate(chatDate)}?`)){await deleteDateRecord(current.id);notify('Đã xóa bản ghi.');onClose()}}}><Trash2 size={16}/>Xóa bản ghi</button>}</div><div className="flex items-center gap-2">{warnings.length>0&&<span className="text-xs font-semibold text-amber-700">⚠ {warnings.length} cảnh báo · vẫn lưu được</span>}<button className="btn-secondary" onClick={close}>Hủy</button><button className="btn-primary" disabled={busy} onClick={()=>void save()}><Save size={17}/>{busy?'Đang lưu…':'Lưu'}</button></div></footer>
    </aside>
  </div>
}
