import { and } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SessionUser } from '../../shared/lib/session.js'
import { buildSendFilterConditions, buildSendListConditions, csvEscape } from './service.js'

const dialect = new PgDialect()

const BULK_USER = {
  id: '00000000-0000-4000-8000-000000000099',
  email: 'ops@example.com',
  displayName: 'Ops',
  role: { id: 'role-1', name: 'Admin', kind: 'admin' },
  isPlatformAdmin: true,
  features: ['email.bulk'],
  mailboxes: null,
  status: 'active',
  lastSeenAt: null,
  notificationPrefs: null,
  navLayout: null,
} as unknown as SessionUser

const SEQ_ID = '00000000-0000-4000-8000-000000000001'
const BATCH_UUID_1 = '11111111-1111-4111-8111-111111111111'
const BATCH_UUID_2 = '22222222-2222-4222-8222-222222222222'

describe('buildSendFilterConditions — RLS proxy recursion guard', () => {
  const prevRls = process.env.RLS_ENABLED
  const prevAppUrl = process.env.DATABASE_URL_APP

  afterEach(() => {
    if (prevRls === undefined) delete process.env.RLS_ENABLED
    else process.env.RLS_ENABLED = prevRls

    if (prevAppUrl === undefined) delete process.env.DATABASE_URL_APP
    else process.env.DATABASE_URL_APP = prevAppUrl

    vi.resetModules()
  })

  it('does not recurse infinitely under RLS_ENABLED=true when filtering by sequenceId', async () => {
    vi.resetModules()
    process.env.RLS_ENABLED = 'true'
    process.env.DATABASE_URL_APP = 'postgres://app:app@127.0.0.1:5432/test'

    const freshService = await import('./service.js')
    const conditions = await freshService.buildSendFilterConditions(BULK_USER, {
      source: 'sequence',
      sequenceId: SEQ_ID,
    })

    const combined = and(...conditions)
    expect(combined).toBeDefined()
    const compiled = dialect.sqlToQuery(combined!)
    expect(compiled.sql).toContain('email_sequence_enrollments')
    expect(compiled.params).toContain(SEQ_ID)
  })
})

describe('buildSendFilterConditions & buildSendListConditions — adverse filter inputs', () => {
  it('parameterizes q containing SQL/ILIKE special characters without throwing', async () => {
    const nasty = `  %_\\'" OR 1=1 --  `
    const conditions = await buildSendListConditions(BULK_USER, {
      q: nasty,
      limit: 50,
      offset: 0,
    })

    const compiled = dialect.sqlToQuery(and(...conditions)!)
    expect(compiled.sql).not.toContain('OR 1=1')
    expect(compiled.sql).toContain('ilike')
    expect(compiled.params.filter((p) => p === `%${nasty}%`)).toHaveLength(3)
  })

  it('ignores sequenceId when source is manual or bulk', async () => {
    for (const source of ['manual', 'bulk'] as const) {
      const conditions = await buildSendFilterConditions(BULK_USER, {
        source,
        sequenceId: SEQ_ID,
      })
      const compiled = dialect.sqlToQuery(and(...conditions)!)
      expect(compiled.sql).not.toContain('email_sequence_enrollments')
      expect(compiled.params).not.toContain(SEQ_ID)
    }
  })

  it('keeps only valid UUIDs from batchIds and drops invalid or injection tokens', async () => {
    const conditions = await buildSendListConditions(BULK_USER, {
      batchIds: `${BATCH_UUID_1},not-a-uuid,'; DROP TABLE email_sends; --,${BATCH_UUID_2}`,
      limit: 50,
      offset: 0,
    })

    const compiled = dialect.sqlToQuery(and(...conditions)!)
    expect(compiled.sql).not.toContain('DROP TABLE')
    expect(compiled.params).toContain(BATCH_UUID_1)
    expect(compiled.params).toContain(BATCH_UUID_2)
    expect(compiled.params).not.toContain('not-a-uuid')
    expect(compiled.params).not.toContain("'; DROP TABLE email_sends; --")
  })

  it('omits batchId filter when batchIds has no valid UUIDs', async () => {
    const conditions = await buildSendListConditions(BULK_USER, {
      batchIds: "not-a-uuid,'; DROP TABLE --",
      limit: 50,
      offset: 0,
    })

    const compiled = dialect.sqlToQuery(and(...conditions)!)
    expect(compiled.sql).not.toContain('batch_id')
    expect(compiled.params).not.toContain('not-a-uuid')
  })
})

describe('csvEscape', () => {
  it('leaves plain ASCII values untouched', () => {
    expect(csvEscape('hello')).toBe('hello')
  })

  it('quotes values containing commas', () => {
    expect(csvEscape('hello, world')).toBe('"hello, world"')
  })

  it('doubles internal quotes and wraps in double quotes', () => {
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""')
  })

  it('quotes values containing LF or CRLF newlines', () => {
    expect(csvEscape('line1\nline2')).toBe('"line1\nline2"')
    expect(csvEscape('line1\r\nline2')).toBe('"line1\r\nline2"')
  })

  it('handles formula-like strings and surrounding spaces predictably', () => {
    expect(csvEscape('=SUM(A1:A2)')).toBe('=SUM(A1:A2)')
    expect(csvEscape('=HYPERLINK("http://x","click")')).toBe('"=HYPERLINK(""http://x"",""click"")"')
    expect(csvEscape('  padded value  ')).toBe('  padded value  ')
  })

  it('handles empty strings and coerced null/undefined', () => {
    const asNull = (): string | null => null
    const asUndefined = (): string | undefined => undefined
    expect(csvEscape('')).toBe('')
    expect(csvEscape(String(asNull() ?? ''))).toBe('')
    expect(csvEscape(String(asUndefined() ?? ''))).toBe('')
  })
})
