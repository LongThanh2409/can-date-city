/** The SOs a selection touches in a list written one per line. A half-selected SO counts as whole, so no cut-off number is ever copied. */
export function selectedSaleOrders(saleOrders: string[], start: number, end: number): string[] {
  if (start >= end) return []
  let offset = 0
  return saleOrders.filter((saleOrder) => {
    const lineStart = offset
    const lineEnd = lineStart + saleOrder.length
    offset = lineEnd + 1
    return start < lineEnd && end > lineStart
  })
}
