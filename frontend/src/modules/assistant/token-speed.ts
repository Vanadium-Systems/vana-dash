import { useRef, useState } from 'react'
import type { AssistantSseEvent } from './sse'

// Below this the rate swings too much to be worth showing.
const MIN_ELAPSED_MS = 500

/**
 * Generation speed of the current reply: live from the text deltas while it streams (one delta
 * is about one token), then the server's figure from `done`, which uses the provider's count.
 */
export function useTokenSpeed() {
  const [tokensPerSecond, setTokensPerSecond] = useState<number | null>(null)
  const startedAt = useRef<number | null>(null)
  const deltas = useRef(0)

  function reset() {
    startedAt.current = null
    deltas.current = 0
    setTokensPerSecond(null)
  }

  function onEvent(event: AssistantSseEvent) {
    if (event.type === 'text_delta') {
      const now = performance.now()
      startedAt.current ??= now
      deltas.current += 1
      const elapsed = now - startedAt.current
      if (elapsed >= MIN_ELAPSED_MS) setTokensPerSecond((deltas.current * 1000) / elapsed)
    } else if (event.type === 'done' && event.outputTokens && event.generationMs) {
      setTokensPerSecond((event.outputTokens * 1000) / event.generationMs)
    }
  }

  return { tokensPerSecond, reset, onEvent }
}
