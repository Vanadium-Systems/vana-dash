import { randomUUID } from 'node:crypto'
import { inArray } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { db } from '../db/client.js'
import { prospectContactPoints, prospects, roles, users } from '../db/schema/index.js'
import { findVisibleProspectsByAddresses } from './prospect-access.js'

const RUN = randomUUID().slice(0, 8)
const prospectIds: string[] = []
const userIds: string[] = []
const roleIds: string[] = []

afterAll(async () => {
  if (prospectIds.length) await db.delete(prospects).where(inArray(prospects.id, prospectIds))
  if (userIds.length) await db.delete(users).where(inArray(users.id, userIds))
  if (roleIds.length) await db.delete(roles).where(inArray(roles.id, roleIds))
})

async function makeUser(label: string) {
  const [role] = await db.insert(roles).values({ name: `QA addr ${label} ${RUN}`, kind: 'custom', features: [] }).returning()
  roleIds.push(role!.id)
  const [user] = await db.insert(users).values({ email: `addr-${label}-${RUN}@example.com`, passwordHash: 'x', displayName: label, roleId: role!.id }).returning()
  userIds.push(user!.id)
  return user!.id
}

async function makeProspect(name: string, email: string, assignedUserId: string | null) {
  const [row] = await db.insert(prospects).values({ name: `${name} ${RUN}`, assignedUserId }).returning()
  prospectIds.push(row!.id)
  await db.insert(prospectContactPoints).values({ prospectId: row!.id, kind: 'email', value: email, valueNormalized: email.toLowerCase() })
  return row!
}

describe('findVisibleProspectsByAddresses', () => {
  it('matches participants case-insensitively and hides what the person may not see', async () => {
    const me = await makeUser('me')
    const other = await makeUser('other')
    const mine = await makeProspect('Mine', `mine-${RUN}@example.com`, me)
    await makeProspect('Theirs', `theirs-${RUN}@example.com`, other)
    const addresses = [`MINE-${RUN}@example.com`, `theirs-${RUN}@example.com`, `nobody-${RUN}@example.com`]

    expect(await findVisibleProspectsByAddresses({ id: me, features: ['clienti.view'] }, addresses)).toEqual([{ id: mine.id, name: mine.name }])
  })

  it('returns nothing without clienti.view, so the thread never names a client to someone without the Clients page', async () => {
    const me = await makeUser('plain')
    await makeProspect('Free', `free-${RUN}@example.com`, null)
    expect(await findVisibleProspectsByAddresses({ id: me, features: ['email.view'] }, [`free-${RUN}@example.com`])).toEqual([])
  })
})
