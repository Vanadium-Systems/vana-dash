/**
 * The embed picker (docs-internal/booking-embed-v2.md): the page and its frame-ancestors, the
 * token gate, and a booking made through it with the visitor's zone. Postgres real; email and push mocked.
 */
import { eq, inArray } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../shared/db/client.js'
import { bookingEmbeds, bookings, calendarEvents, dashboardConfig } from '../../shared/db/schema/index.js'
import type { BookingSettings } from './schema.js'

const sendEmailMock = vi.fn()
vi.mock('../../shared/lib/email.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sendEmail: (...args: unknown[]) => sendEmailMock(...args),
}))
vi.mock('../../shared/lib/call-rooms.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isCallsConfigured: async () => false,
}))
vi.mock('../../shared/lib/push.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  notifyPush: async () => undefined,
}))

const service = await import('./service.js')
const embed = await import('./embed-service.js')
const { buildServer } = await import('../../app.js')

const NOW = new Date('2031-03-02T18:00:00.000Z')
const MONDAY_10 = '2031-03-03T08:00:00.000Z'
const SETTINGS: BookingSettings = { enabled: true, durationMin: 30, bufferMin: 0, minNoticeHours: 0, horizonDays: 7, weekly: [{ weekday: 1, start: '10:00', end: '12:00' }] }
const TOKEN = 'pk_book_' + 'a'.repeat(32)

let savedSettings: unknown
let savedEmbeds: Array<typeof bookingEmbeds.$inferSelect> = []
let app: Awaited<ReturnType<typeof buildServer>>

beforeAll(async () => {
  app = await buildServer()
  const [row] = await db.select().from(dashboardConfig).where(eq(dashboardConfig.key, 'booking.settings'))
  savedSettings = row?.value
  savedEmbeds = await db.select().from(bookingEmbeds)
})

beforeEach(async () => {
  await service.saveSettings(SETTINGS)
  sendEmailMock.mockReset()
  await db.delete(bookingEmbeds)
  await db.insert(bookingEmbeds).values({ publicToken: TOKEN, enabled: true, allowedOrigins: ['https://client.ro', 'https://www.client.ro'] })
})

afterEach(async () => {
  vi.useRealTimers()
  const created = await db.select({ id: bookings.id, eventId: bookings.calendarEventId }).from(bookings).where(eq(bookings.startAt, new Date(MONDAY_10)))
  await db.delete(bookings).where(inArray(bookings.id, created.map((b) => b.id).concat('00000000-0000-0000-0000-000000000000')))
  const events = created.map((b) => b.eventId).filter((id): id is string => Boolean(id))
  if (events.length) await db.delete(calendarEvents).where(inArray(calendarEvents.id, events))
})

afterAll(async () => {
  await db.delete(bookingEmbeds)
  if (savedEmbeds.length) await db.insert(bookingEmbeds).values(savedEmbeds)
  if (savedSettings === undefined) await db.delete(dashboardConfig).where(eq(dashboardConfig.key, 'booking.settings'))
  else await service.saveSettings(savedSettings as BookingSettings)
  await app.close()
})

describe('pagina de embed', () => {
  it('se poate pune în cadru doar pe originile permise', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/public/booking-embed/${TOKEN}/page?lang=en` })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-security-policy']).toContain('frame-ancestors https://client.ro https://www.client.ro')
    expect(res.headers['x-frame-options']).toBeUndefined()
    expect(res.headers['content-type']).toContain('text/html')
    expect(res.body).toContain('/embed/picker.js')
    expect(res.body).toContain('"locale":"en"')
  })

  it('un token necunoscut, oprit sau cu format greșit nu dă pagină, sloturi sau rezervare', async () => {
    await db.update(bookingEmbeds).set({ enabled: false })
    for (const token of ['pk_book_' + 'c'.repeat(32), TOKEN]) {
      expect((await app.inject({ method: 'GET', url: `/api/public/booking-embed/${token}/page` })).statusCode).toBe(404)
      expect((await app.inject({ method: 'GET', url: `/api/public/booking-embed/${token}/slots` })).statusCode).toBe(404)
    }
    expect((await app.inject({ method: 'GET', url: '/api/public/booking-embed/nu-e-token/page' })).statusCode).toBe(422)
  })

  it('fără origini permise nimeni nu o poate pune în cadru', async () => {
    await embed.saveEmbedSettings({ enabled: true, allowedOrigins: [] })
    const [row] = await db.select().from(bookingEmbeds)
    const res = await app.inject({ method: 'GET', url: `/api/public/booking-embed/${row!.publicToken}/page` })
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'")
  })
})

describe('rezervare prin embed', () => {
  it('salvează fusul vizitatorului și îl arată în email lângă ora firmei', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    const res = await app.inject({
      method: 'POST',
      url: `/api/public/booking-embed/${TOKEN}/book`,
      payload: { start: MONDAY_10, name: 'Ionescu Andrei', email: 'andrei@example.com', topic: 'Vrem să vedem VanaGreen', consent: true, locale: 'ro', visitorTimeZone: 'Europe/London' },
    })
    expect(res.statusCode).toBe(201)
    expect(res.json().data).toMatchObject({ start: MONDAY_10, visitorTimeZone: 'Europe/London' })
    const [row] = await db.select().from(bookings).where(eq(bookings.id, res.json().data.bookingId))
    expect(row!.visitorTimeZone).toBe('Europe/London')
    const mail = sendEmailMock.mock.calls[0]![0]
    expect(mail.subject).toContain('08:00 (Europe/London) · 10:00 (Europe/Bucharest)')
    expect(mail.text).not.toContain('ora României')
  })

  it('un fus orar inventat e respins, iar honeypot-ul nu rezervă nimic', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    const base = { start: MONDAY_10, name: 'Ionescu Andrei', email: 'andrei@example.com', topic: 'Vrem să vedem VanaGreen', consent: true }
    const bad = await app.inject({ method: 'POST', url: `/api/public/booking-embed/${TOKEN}/book`, payload: { ...base, visitorTimeZone: 'Marte/Olympus' } })
    expect(bad.statusCode).toBe(422)
    const bot = await app.inject({ method: 'POST', url: `/api/public/booking-embed/${TOKEN}/book`, payload: { ...base, website: 'http://spam' } })
    expect(bot.statusCode).toBe(201)
    expect(await db.select().from(bookings).where(eq(bookings.startAt, new Date(MONDAY_10)))).toHaveLength(0)
    expect(sendEmailMock).not.toHaveBeenCalled()
  })
})
