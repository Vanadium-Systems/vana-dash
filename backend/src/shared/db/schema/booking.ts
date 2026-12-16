import { sql } from 'drizzle-orm'
import { boolean, date, index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { calendarEvents } from './calendar-events.js'
import { standardColumns } from './helpers.js'
import { tenantColumns } from './tenant-column.js'

// Programări publice de pe vanadium.systems (docs/BOOKING.md). Orele de lucru stau în
// dashboard_config['booking.settings']; aici doar intervalele blocate și rezervările.

export const bookingBlocks = pgTable(
  'booking_blocks',
  {
    ...tenantColumns,
    ...standardColumns,
    startAt: timestamp('start_at', { withTimezone: true }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true }).notNull(),
    reason: text('reason'),
  },
  (t) => [index('idx_booking_blocks_range').on(t.startAt, t.endAt)],
)

// One day that replaces the weekly schedule: closed, or with its own intervals ("HH:mm" in the
// company's zone). Hard-deleted: deleting the row puts the day back on the weekly schedule.
export const bookingDateOverrides = pgTable(
  'booking_date_overrides',
  {
    ...tenantColumns,
    id: uuid('id').primaryKey().defaultRandom(),
    date: date('date', { mode: 'string' }).notNull(),
    isClosed: boolean('is_closed').notNull().default(false),
    intervals: jsonb('intervals').$type<Array<{ start: string; end: string }>>().notNull().default(sql`'[]'::jsonb`),
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uq_booking_date_overrides_day').on(t.tenantId, t.date)],
)

// Datele vizitatorului stau aici, nu în calendar, ca purjarea la 90 de zile (jobs/booking-purge.ts)
// să nu atingă calendarul. După purjare rămân doar ora și statusul.
export const bookings = pgTable(
  'bookings',
  {
    ...tenantColumns,
    ...standardColumns,
    calendarEventId: uuid('calendar_event_id').references(() => calendarEvents.id),
    startAt: timestamp('start_at', { withTimezone: true }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true }).notNull(),
    name: text('name'),
    email: text('email'),
    company: text('company'),
    topic: text('topic'),
    // The language of the site page the visitor booked from ('ro', 'en', 'fr'...). Picks the
    // language of the emails and the cancel page they link to.
    locale: text('locale'),
    // IANA zone the visitor booked from (null = the company's zone): the emails show the time in both.
    visitorTimeZone: text('visitor_time_zone'),
    status: text('status').notNull().default('confirmed'),
    // Momentul în care formularul a afișat informarea (nu un acord: temeiul e art. 6(1)(b)).
    consentAt: timestamp('consent_at', { withTimezone: true }).notNull(),
    cancelTokenHash: text('cancel_token_hash'),
    personalDataPurgedAt: timestamp('personal_data_purged_at', { withTimezone: true }),
  },
  (t) => [
    // Ultima apărare contra dublei rezervări: două tranzacții simultane pe același slot, una pică aici.
    uniqueIndex('uq_bookings_confirmed_start').on(t.startAt).where(sql`status = 'confirmed' AND deleted_at IS NULL`),
    uniqueIndex('uq_bookings_cancel_token').on(t.cancelTokenHash),
    index('idx_bookings_end').on(t.endAt),
  ],
)

// The public embed of the booking picker (<iframe> on a client's site). One row per company; the
// token is public by design (it sits in the host page's HTML), so it only opens the slot list and
// the booking form, and only inside the allowed origins (frame-ancestors on the embed page).
export const bookingEmbeds = pgTable(
  'booking_embeds',
  {
    ...tenantColumns,
    id: uuid('id').primaryKey().defaultRandom(),
    publicToken: text('public_token').notNull(),
    enabled: boolean('enabled').notNull().default(false),
    allowedOrigins: text('allowed_origins').array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uq_booking_embeds_token').on(t.publicToken), uniqueIndex('uq_booking_embeds_tenant').on(t.tenantId)],
)
