/**
 * The Sent tab filtered by sequence, on a real database. Under RLS a subquery built with `db` sent the
 * filter into infinite recursion, and all three routes share it.
 */
import { randomUUID } from 'node:crypto'
import argon2 from 'argon2'
import { eq, inArray } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { buildServer } from '../../app.js'
import { db } from '../../shared/db/client.js'
import { emailSends, emailSequenceEnrollments, emailSequences, roles, users } from '../../shared/db/schema/index.js'
import { sessionToken } from '../../shared/testing/session-token.js'

const WINDOW = 'from=2020-04-01T00:00:00.000Z&to=2020-04-02T00:00:00.000Z'
const createdAt = new Date('2020-04-01T10:00:00Z')
const tag = randomUUID().slice(0, 8)
const recipients = { wanted: `wanted-${tag}@example.com`, other: `other-${tag}@example.com`, manual: `manual-${tag}@example.com` }

const [adminRole] = await db.select({ id: roles.id }).from(roles).where(eq(roles.name, 'Admin'))
const app = await buildServer()
await app.ready()

const [person] = await db
  .insert(users)
  .values({ email: `qa-sends-seq-${tag}@example.com`, passwordHash: await argon2.hash('acme-test-password'), displayName: 'QA sequence', roleId: adminRole!.id })
  .returning()
const cookies = { vana_session: await sessionToken(app, person!.id, person!.sessionVersion) }

const sequences = await db
  .insert(emailSequences)
  .values([
    { name: `Wanted ${tag}`, fromIdentity: 'stefan' },
    { name: `Other ${tag}`, fromIdentity: 'stefan' },
  ])
  .returning()
const wanted = sequences.find((s) => s.name.startsWith('Wanted'))!
const other = sequences.find((s) => s.name.startsWith('Other'))!
const enrollments = await db
  .insert(emailSequenceEnrollments)
  .values([
    { sequenceId: wanted.id, recipientEmail: recipients.wanted, status: 'completed' },
    { sequenceId: other.id, recipientEmail: recipients.other, status: 'completed' },
  ])
  .returning()
const enrollmentOf = (sequenceId: string) => enrollments.find((e) => e.sequenceId === sequenceId)!.id
const sends = await db
  .insert(emailSends)
  .values([
    { recipient: recipients.wanted, subject: 'Acme wanted', status: 'delivered', sequenceEnrollmentId: enrollmentOf(wanted.id), createdAt },
    { recipient: recipients.other, subject: 'Acme other', status: 'delivered', sequenceEnrollmentId: enrollmentOf(other.id), createdAt },
    { recipient: recipients.manual, subject: 'Acme manual', status: 'delivered', createdAt },
  ])
  .returning()

afterAll(async () => {
  await db.delete(emailSends).where(inArray(emailSends.id, sends.map((s) => s.id)))
  await db.delete(emailSequences).where(inArray(emailSequences.id, [wanted.id, other.id]))
  await db.delete(users).where(eq(users.id, person!.id))
  await app.close()
})

const get = async (path: string) => {
  const res = await app.inject({ method: 'GET', url: `/api/email/${path}`, cookies })
  expect(res.statusCode, res.body).toBe(200)
  return res
}

describe('sends filtered by sequence', () => {
  const filter = `${WINDOW}&source=sequence&sequenceId=${wanted.id}`

  it('the list has only the sends of that sequence', async () => {
    const { data } = (await get(`sends?${filter}`)).json()
    expect(data.items.map((i: { recipient: string }) => i.recipient)).toEqual([recipients.wanted])
    expect(data.total).toBe(1)
  })

  it('the report counts the same rows', async () => {
    const { data } = (await get(`sends/report?${filter}`)).json()
    expect(data.totals.sent).toBe(1)
  })

  it('the CSV has the same rows', async () => {
    const csv = (await get(`sends/export?${filter}`)).body
    expect(csv).toContain(recipients.wanted)
    expect(csv).not.toContain(recipients.other)
    expect(csv).not.toContain(recipients.manual)
  })

  it('a sequence without sends gives an empty list, not every send', async () => {
    const { data } = (await get(`sends?${WINDOW}&source=sequence&sequenceId=${randomUUID()}`)).json()
    expect(data).toMatchObject({ items: [], total: 0 })
  })
})
