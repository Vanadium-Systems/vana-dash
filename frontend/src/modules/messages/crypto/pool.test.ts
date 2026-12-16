import { describe, expect, it } from 'vitest'
import { mapPool } from './pool'

describe('mapPool', () => {
  it('keeps the input order even when tasks finish out of order', async () => {
    const results = await mapPool([30, 1, 15, 2], 4, async (ms, index) => {
      await new Promise((resolve) => setTimeout(resolve, ms))
      return index
    })
    expect(results.map((r) => (r.status === 'fulfilled' ? r.value : null))).toEqual([0, 1, 2, 3])
  })

  it('does not stop the rest when one task fails', async () => {
    const results = await mapPool([1, 2, 3, 4, 5, 6], 2, async (n) => {
      if (n === 3) throw new Error('boom')
      return n
    })
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled'])
  })

  it('never has more than 4 in flight', async () => {
    let inFlight = 0
    let peak = 0
    const results = await mapPool(Array.from({ length: 20 }, (_, i) => i), 4, async (n) => {
      inFlight += 1
      peak = Math.max(peak, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 2))
      inFlight -= 1
      if (n % 5 === 0) throw new Error('boom')
    })
    expect(results).toHaveLength(20)
    expect(peak).toBe(4)
  })
})
