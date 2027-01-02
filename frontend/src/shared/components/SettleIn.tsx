import { useIsFetching, useQueryClient, type Query } from '@tanstack/react-query'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Skeleton } from '@/shared/components/ui/skeleton'
import { cn } from '@/shared/lib/utils'

// Past this the page shows what it has: one slow request must not hide the rest.
const MAX_WAIT_MS = 1500

/**
 * A stack of cards that load on their own: each one arriving (or turning out empty) pushed the ones
 * under it. The stack stays under a skeleton until the first load of every query is done, then
 * shows once, in place. The cards are mounted meanwhile, so their requests start at once.
 */
export function SettleIn({
  className,
  queryPrefixes,
  children,
}: {
  className?: string
  queryPrefixes?: readonly string[]
  children: ReactNode
}) {
  const queryClient = useQueryClient()
  const predicate = useCallback(
    (query: Query) => {
      if (query.state.data !== undefined) return false
      if (!queryPrefixes) return true
      const prefix = query.queryKey[0]
      return typeof prefix === 'string' && queryPrefixes.includes(prefix)
    },
    [queryPrefixes],
  )
  const loading = useIsFetching({ predicate })
  const [settled, setSettled] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), MAX_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    // Re-check live cache state: on mount, child queries start after SettleIn's first render.
    if (settled || loading > 0 || queryClient.isFetching({ predicate }) > 0) return
    setSettled(true)
  }, [settled, loading, queryClient, predicate])

  return (
    <div className="relative" aria-busy={!settled}>
      {settled ? null : (
        <div className="absolute inset-x-0 top-0 space-y-6" aria-hidden="true">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      )}
      <div className={cn(className, !settled && 'invisible')}>{children}</div>
    </div>
  )
}
