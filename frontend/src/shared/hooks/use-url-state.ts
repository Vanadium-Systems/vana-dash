import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'

// Changes of the current tick. The router hands every setter the params of the last render, so a
// second one would put back what the first removed ("Reset filters" kept all but the last).
const pending = new Map<string, string | null>()

export function useUrlState(key: string, defaultValue = ''): [string, (value: string) => void] {
  const [searchParams, setSearchParams] = useSearchParams()
  const value = searchParams.get(key) ?? defaultValue

  const setValue = useCallback(
    (next: string) => {
      if (pending.size === 0) queueMicrotask(() => pending.clear())
      pending.set(key, next === defaultValue ? null : next)
      setSearchParams(
        (current) => {
          const params = new URLSearchParams(current)
          for (const [name, change] of pending) {
            if (change === null) params.delete(name)
            else params.set(name, change)
          }
          return params
        },
        { replace: true },
      )
    },
    [key, defaultValue, setSearchParams],
  )

  return [value, setValue]
}
