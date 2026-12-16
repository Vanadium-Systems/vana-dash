import { describe, expect, it } from 'vitest'
import { formatSlotLabel } from './service.js'

const BUCHAREST = 'Europe/Bucharest'

describe('formatSlotLabel', () => {
  const winter = new Date('2031-03-03T08:00:00.000Z')

  it('keeps the single-clock label when there is no visitor zone or it is the same', () => {
    expect(formatSlotLabel(winter, BUCHAREST, 'ro')).toBe('Lun 03.03, 10:00')
    expect(formatSlotLabel(winter, BUCHAREST, 'ro', null)).toBe('Lun 03.03, 10:00')
    expect(formatSlotLabel(winter, BUCHAREST, 'ro', BUCHAREST)).toBe('Lun 03.03, 10:00')
  })

  it('shows the visitor clock first and the company clock second', () => {
    expect(formatSlotLabel(winter, BUCHAREST, 'ro', 'Europe/London')).toBe('Lun 03.03, 08:00 (Europe/London) · 10:00 (Europe/Bucharest)')
    expect(formatSlotLabel(winter, BUCHAREST, 'en', 'Europe/London')).toMatch(/^Mon 03\/03, 08:00 \(Europe\/London\) · 10:00 \(Europe\/Bucharest\)$/)
  })

  it('puts the company clock first for the internal notice', () => {
    expect(formatSlotLabel(winter, BUCHAREST, 'ro', 'Europe/London', 'company')).toBe('Lun 03.03, 10:00 (Europe/Bucharest) · 08:00 (Europe/London)')
  })

  it('repeats the day on the second clock when it falls on another calendar day', () => {
    // 22:00 on 3 March in New York is already 05:00 on 4 March in Bucharest.
    expect(formatSlotLabel(new Date('2031-03-04T03:00:00.000Z'), BUCHAREST, 'ro', 'America/New_York')).toBe('Lun 03.03, 22:00 (America/New_York) · Mar 04.03, 05:00 (Europe/Bucharest)')
  })

  it('follows each zone through its own DST change', () => {
    // US clocks go forward on 9 March 2031, Romania's on 30 March: for three weeks the gap is 6 hours, not 7.
    expect(formatSlotLabel(new Date('2031-03-07T14:00:00.000Z'), BUCHAREST, 'ro', 'America/New_York')).toBe('Vin 07.03, 09:00 (America/New_York) · 16:00 (Europe/Bucharest)')
    expect(formatSlotLabel(new Date('2031-03-10T14:00:00.000Z'), BUCHAREST, 'ro', 'America/New_York')).toBe('Lun 10.03, 10:00 (America/New_York) · 16:00 (Europe/Bucharest)')
    // After 30 March both are on summer time again: the gap is 7 hours.
    expect(formatSlotLabel(new Date('2031-04-01T14:00:00.000Z'), BUCHAREST, 'ro', 'America/New_York')).toBe('Mar 01.04, 10:00 (America/New_York) · 17:00 (Europe/Bucharest)')
  })
})
