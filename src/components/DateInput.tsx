import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { maskDateTyping, monthGrid, parseVietnameseDate, todayVietnam, toVietnameseDateText } from '../lib/date'

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
const MONTHS = Array.from({ length: 12 }, (_, index) => `Tháng ${index + 1}`)

/**
 * Vietnamese date field: type dd/mm/yyyy (slashes are added while typing) or pick from a calendar.
 * Replaces the native date input, whose language follows the browser and is often English.
 */
export function DateInput({ value, onChange, className = '', placeholder = 'dd/mm/yyyy', ariaLabel }: { value: string; onChange: (value: string) => void; className?: string; placeholder?: string; ariaLabel?: string }) {
  const [text, setText] = useState(() => toVietnameseDateText(value))
  const [syncedValue, setSyncedValue] = useState(value)
  // A value set from outside (copying a lot, clearing the form) replaces what was typed.
  if (value !== syncedValue) { setSyncedValue(value); setText(toVietnameseDateText(value)) }
  const [open, setOpen] = useState(false)
  const typedInvalid = text.trim() !== '' && parseVietnameseDate(text) === null
  const wrapRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const commit = (next: string) => { setSyncedValue(next); onChange(next) }
  const handleType = (raw: string) => {
    const masked = maskDateTyping(raw)
    setText(masked)
    if (!masked.trim()) commit('')
    else { const parsed = parseVietnameseDate(masked); if (parsed && parsed !== value) commit(parsed) }
  }
  const pick = (date: string) => { setText(toVietnameseDateText(date)); commit(date); setOpen(false); inputRef.current?.focus() }

  return <div ref={wrapRef} className={`relative ${className}`}>
    <input ref={inputRef} className={`input pr-10 ${typedInvalid ? 'border-rose-400 bg-rose-50' : ''}`} inputMode="numeric" autoComplete="off" placeholder={placeholder} aria-label={ariaLabel} aria-invalid={typedInvalid} value={text}
      onChange={(event) => handleType(event.target.value)}
      onBlur={() => { if (typedInvalid) setText(toVietnameseDateText(value)) }}
      onKeyDown={(event) => { if (event.key === 'ArrowDown' && event.altKey) setOpen(true) }}/>
    <button type="button" className="absolute right-1 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-brand-700" onClick={() => setOpen((current) => !current)} aria-label="Mở lịch chọn ngày" aria-expanded={open}><CalendarDays size={17}/></button>
    {open && <CalendarPopover anchor={wrapRef} value={value} onPick={pick} onClose={() => setOpen(false)}/>}
  </div>
}

function CalendarPopover({ anchor, value, onPick, onClose }: { anchor: React.RefObject<HTMLDivElement | null>; value: string; onPick: (date: string) => void; onClose: () => void }) {
  const today = todayVietnam()
  const start = value || today
  const [year, setYear] = useState(Number(start.slice(0, 4)))
  const [month, setMonth] = useState(Number(start.slice(5, 7)))
  const [position, setPosition] = useState<{ top: number; left: number }>()
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()

  // Fixed to the viewport so scrolling drawers and tables cannot clip it.
  useLayoutEffect(() => {
    const place = () => {
      const box = anchor.current?.getBoundingClientRect()
      if (!box) return
      const width = 296, height = panelRef.current?.offsetHeight ?? 360
      const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8))
      const below = box.bottom + 4
      const top = below + height > window.innerHeight - 8 && box.top - height - 4 > 8 ? box.top - height - 4 : below
      setPosition({ top, left })
    }
    place()
    window.addEventListener('resize', place); window.addEventListener('scroll', place, true)
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [anchor])

  useEffect(() => {
    const outside = (event: PointerEvent) => { const target = event.target as Node; if (!panelRef.current?.contains(target) && !anchor.current?.contains(target)) onClose() }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }
    document.addEventListener('pointerdown', outside); window.addEventListener('keydown', escape, true)
    return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('keydown', escape, true) }
  }, [anchor, onClose])

  const shift = (delta: number) => { const index = year * 12 + (month - 1) + delta; setYear(Math.floor(index / 12)); setMonth(index % 12 + 1) }
  const currentYear = Number(today.slice(0, 4))
  const years = Array.from({ length: 9 }, (_, index) => currentYear - 6 + index)
  if (!years.includes(year)) years.push(year)
  years.sort((a, b) => a - b)

  return createPortal(<div ref={panelRef} role="dialog" aria-labelledby={titleId} className="fixed z-[90] w-[296px] rounded-xl border bg-white p-3 shadow-2xl" style={{ top: position?.top ?? -9999, left: position?.left ?? -9999 }}>
    <div className="mb-2 flex items-center gap-1">
      <button type="button" className="icon-btn h-8 w-8" onClick={() => shift(-1)} aria-label="Tháng trước"><ChevronLeft size={16}/></button>
      <span id={titleId} className="sr-only">{MONTHS[month - 1]} năm {year}</span>
      <select className="input h-8 flex-1 px-1.5 font-semibold" value={month} onChange={(event) => setMonth(Number(event.target.value))} aria-label="Chọn tháng">{MONTHS.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}</select>
      <select className="input h-8 w-20 px-1.5 font-semibold" value={year} onChange={(event) => setYear(Number(event.target.value))} aria-label="Chọn năm">{years.map((item) => <option key={item} value={item}>{item}</option>)}</select>
      <button type="button" className="icon-btn h-8 w-8" onClick={() => shift(1)} aria-label="Tháng sau"><ChevronRight size={16}/></button>
    </div>
    <div className="grid grid-cols-7 gap-0.5 text-center">
      {WEEKDAYS.map((day) => <span key={day} className={`py-1 text-[11px] font-bold ${day === 'CN' ? 'text-rose-500' : 'text-slate-500'}`}>{day}</span>)}
      {monthGrid(year, month).map((date, index) => date
        ? <button type="button" key={date} onClick={() => onPick(date)} className={`h-9 rounded-lg text-sm font-medium transition ${date === value ? 'bg-brand-600 text-white' : date === today ? 'border border-brand-500 text-brand-700 hover:bg-brand-50' : 'text-slate-700 hover:bg-slate-100'}`} aria-label={toVietnameseDateText(date)} aria-pressed={date === value}>{Number(date.slice(8))}</button>
        : <span key={`pad-${index}`}/>)}
    </div>
    <div className="mt-2 flex justify-between border-t pt-2">
      <button type="button" className="rounded-md px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100" onClick={() => onPick('')}>Xóa</button>
      <button type="button" className="rounded-md px-2 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50" onClick={() => onPick(today)}>Hôm nay</button>
    </div>
  </div>, document.body)
}
