import { useEffect, useRef, useState } from 'react'

/**
 * Renders a long list in pages: the first `pageSize` items, then the next page each time the
 * sentinel element scrolls into view (or "Xem thêm" is pressed). Resets when `resetKey` changes.
 */
export function useIncrementalList<T>(items: T[], pageSize = 50, resetKey: unknown = items) {
  const [count, setCount] = useState(pageSize)
  const [lastKey, setLastKey] = useState(resetKey)
  if (resetKey !== lastKey) { setLastKey(resetKey); setCount(pageSize) }
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const hasMore = count < items.length
  const loadMore = () => setCount((current) => Math.min(current + pageSize, items.length))
  useEffect(() => {
    const node = sentinelRef.current
    if (!node || !hasMore || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) setCount((current) => current + pageSize) }, { rootMargin: '200px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasMore, pageSize, count])
  return { visible: items.slice(0, count), hasMore, loadMore, sentinelRef, total: items.length }
}
