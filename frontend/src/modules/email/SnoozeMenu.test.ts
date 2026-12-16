import { afterEach, describe, expect, it } from 'vitest'
import { companyTimeZone, setCompanyTimeZone } from '@/shared/lib/format'
import { snoozeOptions } from './SnoozeMenu'

const initialTimeZone = companyTimeZone()

afterEach(() => {
  setCompanyTimeZone(initialTimeZone)
})

describe('snoozeOptions', () => {
  it('computes tomorrow 09:00 and next Monday 09:00 in Europe/Bucharest', () => {
    setCompanyTimeZone('Europe/Bucharest')
    // Wednesday 2026-01-14 10:00 in Bucharest (UTC+2)
    const now = new Date('2026-01-14T08:00:00Z')
    const options = snoozeOptions(now)

    const laterToday = options.find((o) => o.key === 'laterToday')
    const tomorrow = options.find((o) => o.key === 'tomorrow')
    const nextWeek = options.find((o) => o.key === 'nextWeek')

    expect(laterToday?.at.toISOString()).toBe('2026-01-14T16:00:00.000Z') // 18:00 EET
    expect(tomorrow?.at.toISOString()).toBe('2026-01-15T07:00:00.000Z') // 09:00 EET
    expect(nextWeek?.at.toISOString()).toBe('2026-01-19T07:00:00.000Z') // Monday 09:00 EET
  })

  it('computes tomorrow 09:00 in America/New_York even when UTC date is already the next day', () => {
    setCompanyTimeZone('America/New_York')
    // 2026-06-15 02:00Z is still Sunday 2026-06-14 22:00 in New York (EDT, UTC-4)
    const now = new Date('2026-06-15T02:00:00Z')
    const options = snoozeOptions(now)

    expect(options.find((o) => o.key === 'laterToday')).toBeUndefined()
    // Tomorrow in New York is Monday 2026-06-15 09:00 EDT = 13:00Z
    expect(options.find((o) => o.key === 'tomorrow')?.at.toISOString()).toBe('2026-06-15T13:00:00.000Z')
    // Next Monday in New York is also Monday 2026-06-15 09:00 EDT = 13:00Z
    expect(options.find((o) => o.key === 'nextWeek')?.at.toISOString()).toBe('2026-06-15T13:00:00.000Z')
  })

  it('respects DST transition day for tomorrow 09:00', () => {
    setCompanyTimeZone('Europe/Bucharest')
    // Saturday 2026-03-28 12:00 EET (UTC+2); clocks spring forward on Sunday 2026-03-29 to EEST (UTC+3)
    const now = new Date('2026-03-28T10:00:00Z')
    const options = snoozeOptions(now)

    // Sunday 2026-03-29 09:00 EEST = 06:00Z
    expect(options.find((o) => o.key === 'tomorrow')?.at.toISOString()).toBe('2026-03-29T06:00:00.000Z')
  })
})
