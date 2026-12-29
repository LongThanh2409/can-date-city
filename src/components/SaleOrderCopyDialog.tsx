import { useEffect, useMemo, useRef, useState } from 'react'
import { Copy, X } from 'lucide-react'
import { repeatedSaleOrders } from '../lib/reportExport'
import { selectedSaleOrders } from '../lib/saleOrderSelection'

type SaleOrderCopyDialogProps = {
  saleOrders: string[]
  onClose: () => void
  notify: (message: string, error?: boolean) => void
}

/** Lists the SOs one per line, so any run of them can be dragged over and copied, or all of them at once. Pastes into Excel as one column. */
export function SaleOrderCopyDialog({ saleOrders, onClose, notify }: SaleOrderCopyDialogProps) {
  const listRef = useRef<HTMLTextAreaElement>(null)
  const [selection, setSelection] = useState({ start: 0, end: 0 })
  const selected = useMemo(() => selectedSaleOrders(saleOrders, selection.start, selection.end), [saleOrders, selection])
  const repeated = useMemo(() => repeatedSaleOrders(saleOrders), [saleOrders])

  // Runs before the export dialog's own Escape handler, so Escape closes only this dialog.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [onClose])

  // React's onSelect waits for the mouse to be released; this keeps the count live while dragging.
  useEffect(() => {
    const readSelection = () => {
      const list = listRef.current
      if (list) setSelection((previous) => previous.start === list.selectionStart && previous.end === list.selectionEnd ? previous : { start: list.selectionStart, end: list.selectionEnd })
    }
    document.addEventListener('selectionchange', readSelection)
    return () => document.removeEventListener('selectionchange', readSelection)
  }, [])

  const copy = async (items: string[]) => {
    try { await navigator.clipboard.writeText(items.join('\n')); notify(`Đã sao chép ${items.length} SO, dán vào Excel thành một cột.`) }
    catch { notify('Không thể sao chép SO. Hãy bôi đen rồi nhấn Ctrl+C hoặc ⌘C.', true) }
  }

  return <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="sale-order-copy-title">
    <section className="flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
      <header className="flex items-start justify-between gap-3 border-b px-5 py-4">
        <div>
          <h2 id="sale-order-copy-title" className="text-lg font-bold text-slate-900">Copy SO</h2>
          <p className="mt-0.5 text-xs text-slate-500">Kéo chuột để chọn các SO cần lấy rồi bấm “Copy đã chọn” hoặc nhấn Ctrl+C / ⌘C. SO bôi dở vẫn được copy đủ số.</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Đóng danh sách SO"><X size={18}/></button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-2 p-5">
        <p className="text-sm text-slate-600" aria-live="polite">Đang chọn <strong className="text-brand-700">{selected.length}</strong> / {saleOrders.length} SO</p>
        <textarea ref={listRef} readOnly autoFocus spellCheck={false} aria-label="Danh sách SO, mỗi dòng một SO" className="input h-[50vh] min-h-32 shrink resize-none py-2 font-mono text-base leading-7 selection:bg-brand-600 selection:text-white" value={saleOrders.join('\n')}
          onCopy={(event) => { if (!selected.length) return; event.preventDefault(); event.clipboardData.setData('text/plain', selected.join('\n')); notify(`Đã sao chép ${selected.length} SO, dán vào Excel thành một cột.`) }}/>
        {repeated.length > 0 && <p className="max-h-20 overflow-auto text-xs font-bold text-amber-700">SO lặp lại: {repeated.map(({ saleOrder, count }) => `${saleOrder} (${count} lần)`).join(', ')}</p>}
      </div>
      <footer className="flex flex-wrap justify-end gap-2 border-t px-5 py-4">
        {/* Keeping focus in the list leaves the selection highlighted after the click. */}
        <button type="button" className="btn-secondary" disabled={!selected.length} onMouseDown={(event) => event.preventDefault()} onClick={() => void copy(selected)}><Copy size={16}/>Copy đã chọn ({selected.length})</button>
        <button type="button" className="btn-primary" onMouseDown={(event) => event.preventDefault()} onClick={() => void copy(saleOrders)}><Copy size={16}/>Copy hết {saleOrders.length} SO</button>
      </footer>
    </section>
  </div>
}
