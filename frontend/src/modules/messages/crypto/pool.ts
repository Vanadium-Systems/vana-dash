// Caps how many tasks run at once (decrypting is CPU work on the main thread: wasm + IndexedDB).
export function createPool(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  let running = 0
  const waiting: (() => void)[] = []
  const release = () => {
    running -= 1
    waiting.shift()?.()
  }
  return async (task) => {
    if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve))
    running += 1
    try {
      return await task()
    } finally {
      release()
    }
  }
}

/** Runs `task` over `items` with at most `limit` in flight; results keep the input order and a failure stays in its own slot. */
export function mapPool<I, O>(items: readonly I[], limit: number, task: (item: I, index: number) => Promise<O>): Promise<PromiseSettledResult<O>[]> {
  const pool = createPool(limit)
  return Promise.allSettled(items.map((item, index) => pool(() => task(item, index))))
}
