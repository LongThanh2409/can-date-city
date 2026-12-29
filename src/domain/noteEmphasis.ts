/** `saleOrder` marks an SO (or a "+" chain of SOs), which the sheet prints in its own colour. */
export type SaleNoteRun = { text: string; bold: boolean; saleOrder?: boolean }
export type SaleNoteEmphasis = { runs: SaleNoteRun[]; emphasizeName: boolean; designatedPercents: number[] }

const NOT_SHIPPED = /(?:^|[^A-Z0-9])(?:K|KO|KHONG)\s+DI\b/
const SPECIAL_HANDLING = /\bDI\s+NOT\b|\bNOT\s+CAN\b|\bTRON\b|\bTI\s+LE\b/
// "DATE 9/10" is a production date and "1.879" a quantity, so neither may be read as a percent.
const DATE_VALUE = /(?:\b(TREN|TU)\s+)?\bDATE\s+(?:(TREN|TU)\s+)?(\d{1,3})(?![\d/]|\.\d)\s*%?((?:\s*(?:VA|,|\+)\s*\d{1,3}(?![\d/]|\.\d))*)/g
const BARE_PERCENT = /\bDI\s+(TREN\s+|TU\s+)?(\d{1,3})(?![\d/]|\.\d|\s*G(?:OI)?\b)/g
const FIFO_QUANTITY = /\bFIFO\s+(\d[\d.,]*(?:\s*G(?:OI)?)?)(?![\dA-Z/%])/
// Commas also separate customers ("AEON, BIGC ĐI DATE 66"), and "CÁC BHX CÒN LẠI ĐI DATE 67" is
// its own instruction, so "CÒN LẠI" only opens a clause after a separator or a finished date.
const CLAUSE_BOUNDARY = /\n|[,;]\s*(?=CON\s+LAI\b)|(?<=[\d%])\s+(?=CON\s+LAI\s+DI\b)/g
// An SO is 4 digits, a letter and 4 or 5 digits: 6150G74766, 2654A05289, 2554A0586.
const SALE_ORDER = /(?<!\d)(\d{4}[A-Z])(\d{4,5})(?!\d)/g
// Sale shortens the next SOs of a "+" chain to their last digits: "6150G74766+74771" also names
// 6150G74771. A number followed by a unit, a percent or a date part is not an SO.
const SALE_ORDER_SHORTHAND = /\s*\+\s*(\d{3,5})(?![\dA-Z%/]|[.,]\d|\s*(?:G|GOI|KG|THUNG)\b)/y
const SALE_ORDER_JOINER = /^\s*\+\s*$/

type SaleOrderMatch = { start: number; end: number; value: string }

// Keeps every character at the same index, so a match on the folded text marks the original text.
function foldText(text: string) {
  return text.split('').map((char) => {
    const folded = char.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace('Đ', 'D')
    return folded.length === 1 ? folded : char
  }).join('')
}

function saleOrderMatches(folded: string) {
  const matches: SaleOrderMatch[] = []
  for (const match of folded.matchAll(SALE_ORDER)) {
    const prefix = match[1]
    let digits = match[2]
    matches.push({ start: match.index, end: match.index + match[0].length, value: prefix + digits })
    SALE_ORDER_SHORTHAND.lastIndex = match.index + match[0].length
    for (let tail = SALE_ORDER_SHORTHAND.exec(folded); tail && tail[1].length <= digits.length; tail = SALE_ORDER_SHORTHAND.exec(folded)) {
      digits = digits.slice(0, digits.length - tail[1].length) + tail[1]
      const end = tail.index + tail[0].length
      matches.push({ start: end - tail[1].length, end, value: prefix + digits })
    }
  }
  return matches
}

/** Every SO a note names, written out in full and in order: "6150G74766+74771" gives 6150G74766 and 6150G74771. */
export function saleOrderNumbers(note: string) {
  return saleOrderMatches(foldText(note.normalize('NFC'))).map((match) => match.value)
}

/** The admin note is bold throughout, so only its SOs are set apart. */
export function adminNoteRuns(note: string): SaleNoteRun[] {
  const text = note.normalize('NFC')
  const orders = saleOrderMatches(foldText(text))
  const runs: SaleNoteRun[] = []
  let position = 0
  orders.forEach((order, index) => {
    if (order.start > position) runs.push({ text: text.slice(position, order.start), bold: true })
    const last = runs.at(-1)
    const next = orders[index + 1]
    const end = next && SALE_ORDER_JOINER.test(text.slice(order.end, next.start)) ? next.start : order.end
    if (last?.saleOrder) last.text += text.slice(order.start, end)
    else runs.push({ text: text.slice(order.start, end), bold: true, saleOrder: true })
    position = end
  })
  if (position < text.length) runs.push({ text: text.slice(position), bold: true })
  return runs
}

function clauseRanges(folded: string) {
  const starts = [0, ...[...folded.matchAll(CLAUSE_BOUNDARY)].map((match) => match.index + match[0].length)]
  return starts.map((start, index) => [start, starts[index + 1] ?? folded.length] as const)
}

// "ĐI DATE 70" names that exact date, so the lot is marked. "TRÊN 70" and "TỪ 67" are ranges and name no lot.
function exactPercents(clause: string) {
  const percents: number[] = []
  for (const match of clause.matchAll(DATE_VALUE)) {
    if (match[1] || match[2]) continue
    percents.push(Number(match[3]), ...[...match[4].matchAll(/\d+/g)].map((value) => Number(value[0])))
  }
  for (const match of clause.matchAll(BARE_PERCENT)) if (!match[1]) percents.push(Number(match[2]))
  return percents.filter((percent) => percent <= 100)
}

// A plain "ĐI FIFO" (also "SỸ ĐI FIFO", wholesale points) is the normal flow and a "K ĐI" line
// ships nothing, so both stay regular text. Bold is kept for what the storekeeper could get wrong:
// a date named for a customer, special handling, and the quantity limit of a FIFO line.
// Every SO is bold and marked too, in any clause, with the "+" that chains SOs together.
export function analyzeSaleNote(note: string): SaleNoteEmphasis {
  const text = note.normalize('NFC')
  const folded = foldText(text)
  const bold = new Array<boolean>(text.length).fill(false)
  const mark = (start: number, end: number) => bold.fill(true, start, end)
  const designatedPercents = new Set<number>()
  let emphasizeName = false
  for (const [start, end] of clauseRanges(folded)) {
    const clause = folded.slice(start, end)
    if (NOT_SHIPPED.test(clause)) continue
    const hasDate = clause.search(DATE_VALUE) >= 0 || clause.search(BARE_PERCENT) >= 0
    exactPercents(clause).forEach((percent) => designatedPercents.add(percent))
    if (SPECIAL_HANDLING.test(clause) || hasDate) {
      emphasizeName = true
      mark(start, start + clause.replace(/[\s,;.]+$/, '').length)
      continue
    }
    const quantity = FIFO_QUANTITY.exec(clause)
    if (!quantity) continue
    const quantityEnd = start + quantity.index + quantity[0].length
    mark(quantityEnd - quantity[1].length, quantityEnd)
  }
  const saleOrder = new Array<boolean>(text.length).fill(false)
  const orders = saleOrderMatches(folded)
  orders.forEach((order, index) => {
    const next = orders[index + 1]
    const end = next && SALE_ORDER_JOINER.test(folded.slice(order.end, next.start)) ? next.start : order.end
    mark(order.start, end)
    saleOrder.fill(true, order.start, end)
  })
  const runs: SaleNoteRun[] = []
  bold.forEach((isBold, index) => {
    const last = runs.at(-1)
    if (last?.bold === isBold && Boolean(last.saleOrder) === saleOrder[index]) last.text += text[index]
    else runs.push(saleOrder[index] ? { text: text[index], bold: isBold, saleOrder: true } : { text: text[index], bold: isBold })
  })
  return { runs, emphasizeName, designatedPercents: [...designatedPercents] }
}
