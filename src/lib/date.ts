const formatter = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' })

export function todayVietnam(): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return `${pick('year')}-${pick('month')}-${pick('day')}`
}

export function formatDate(value?: string): string {
  if (!value) return '—'
  const [year, month, day] = value.split('-').map(Number)
  if (!year || !month || !day) return value
  return formatter.format(new Date(Date.UTC(year, month - 1, day, 12)))
}

export function previousCalendarDay(value: string): string {
  const date = new Date(`${value}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

/** Whole days from one yyyy-mm-dd date to another; NaN when either is not a date. */
export function daysBetween(from: string, to: string): number {
  const utc = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : Number.NaN
  return Math.round((utc(to) - utc(from)) / 86_400_000)
}

export function closestPreviousDate(current: string, availableDates: string[]): string | undefined {
  return [...new Set(availableDates)].filter((date) => date < current).sort().at(-1)
}

const isRealDate = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** Reads a date typed as dd/mm/yyyy (also dd-mm-yyyy, dd.mm.yy or ddmmyyyy) into yyyy-mm-dd; null when it is not a real date. */
export function parseVietnameseDate(text: string): string | null {
  const trimmed = text.trim()
  let match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(trimmed)
  if (!match) match = /^(\d{2})(\d{2})(\d{4}|\d{2})$/.exec(trimmed)
  if (!match) return null
  const day = Number(match[1]), month = Number(match[2])
  const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3])
  if (year < 1900 || !isRealDate(year, month, day)) return null
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** yyyy-mm-dd to dd/mm/yyyy for a text field; empty for anything else. */
export function toVietnameseDateText(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : ''
}

/** Adds the slashes while someone types only digits, so 05112026 shows as 05/11/2026. */
export function maskDateTyping(text: string): string {
  if (/[^\d]/.test(text.replace(/\//g, ''))) return text
  const digits = text.replace(/\D/g, '').slice(0, 8)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
}

/** Calendar cells for a month, weeks starting Monday; null pads the days before the 1st and after the last day. */
export function monthGrid(year: number, month: number): (string | null)[] {
  const first = new Date(Date.UTC(year, month - 1, 1))
  const lead = (first.getUTCDay() + 6) % 7
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const cells: (string | null)[] = Array(lead).fill(null)
  for (let day = 1; day <= days; day++) cells.push(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`)
  while (cells.length % 7) cells.push(null)
  return cells
}
