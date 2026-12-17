/**
 * Every route the catalog gives to a feature must be open to a non-admin who holds that feature
 * (and its page gate). The admin sees everything, so only a narrow role proves it: a service that
 * checks is_platform_admin or the role kind instead of the feature answers 403 here (a2c3b234,
 * 71ee1335). The request is deliberately empty (random ids, no query, body {}): anything but 403
 * means the route let the person in, and the empty input stops at validation or a 404.
 */
import argon2 from 'argon2'
import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildServer } from '../src/app.js'
import { db } from '../src/shared/db/client.js'
import { archiveFolders, roles, users } from '../src/shared/db/schema/index.js'
import { FEATURES, PAGES } from '../src/shared/lib/features.js'
import { sessionToken } from '../src/shared/testing/session-token.js'

// An SSE stream stays open for as long as the socket lives, so inject would never return.
const SKIPPED = new Set(['GET /api/chat/stream'])

// A 403 with one of these codes is a right the feature alone does not give (another feature, or
// the object itself: a mailbox assigned to the person, one's own calendar). The catalog has no
// mark for that, so each is named with its reason. The first two groups are the ones to decide on:
// the route sits under a feature that is not enough to use it.
const EXPECTED_403 = new Map<string, string>([
  ['GET /api/prospects/health', 'HEALTH_FORBIDDEN: intentional, the health tab needs clienti.prospectare (health-routes.ts:20)'],
  ['GET /api/prospects/health/duplicates', 'HEALTH_FORBIDDEN: intentional, the health tab needs clienti.prospectare (health-routes.ts:20)'],
  ['POST /api/prospects/scoring/preview', 'SCORING_FORBIDDEN: intentional, scoring is a company decision, needs clienti.repartizare (score-signals-service.ts:28)'],
  ['PATCH /api/prospects/signals/:id', 'SCORING_FORBIDDEN: intentional, scoring is a company decision, needs clienti.repartizare (score-signals-service.ts:28)'],
  ['DELETE /api/prospects/signals/:id', 'SCORING_FORBIDDEN: intentional, scoring is a company decision, needs clienti.repartizare (score-signals-service.ts:28)'],
  ['POST /api/email/drafts', 'MAILBOX_FORBIDDEN: the mailbox is not assigned to the person (email/mailboxes.ts:57)'],
  ['DELETE /api/calendar/shares/:ownerUserId/:userId', 'SHARE_NOT_ALLOWED: only the owner shares a calendar (calendar/service.ts:664)'],
])

const FAKE_ID = '00000000-0000-4000-8000-000000000000'
const WITH_BODY = new Set(['POST', 'PUT', 'PATCH'])

let app: Awaited<ReturnType<typeof buildServer>>
const roleIds: string[] = []
const userIds: string[] = []

// Some routes reach an external API even with empty input (CoinGecko, Resend); no request leaves.
const blocked: string[] = []

beforeAll(async () => {
  vi.stubGlobal('fetch', async (input: unknown) => {
    blocked.push(String((input as { url?: string })?.url ?? input))
    throw new Error('external request blocked by the test')
  })
  app = await buildServer()
  await app.ready()
})

afterAll(async () => {
  // GET /api/archive/spaces creates the person's root folder, and its FK is restrict.
  if (userIds.length) await db.delete(archiveFolders).where(inArray(archiveFolders.ownerUserId, userIds))
  for (const id of userIds) await db.delete(users).where(eq(users.id, id))
  for (const id of roleIds) await db.delete(roles).where(eq(roles.id, id))
  await app.close()
  vi.unstubAllGlobals()
})

describe('routes of a feature, as a non-admin who has it', () => {
  it('none answers 403', async () => {
    const passwordHash = await argon2.hash('parola-de-test-123')
    const run = Date.now().toString(36)
    const byFeature = new Map<string, string[]>()
    for (const [route, feature] of app.featureGuard.routes) {
      if (feature === null || SKIPPED.has(route)) continue
      byFeature.set(feature, [...(byFeature.get(feature) ?? []), route])
    }

    const failures: string[] = []
    let tested = 0
    let n = 0
    for (const [key, routes] of byFeature) {
      const gate = PAGES.find((p) => p.key === FEATURES.find((f) => f.key === key)!.page)?.viewFeature
      const features = [...new Set([...(gate ? [gate] : []), key])].sort()
      const [role] = await db.insert(roles).values({ name: `QA non-admin ${run} ${++n}`, kind: 'custom', features }).returning()
      roleIds.push(role!.id)
      const [user] = await db
        .insert(users)
        .values({ email: `qa-non-admin-${run}-${n}@test.local`, passwordHash, displayName: 'QA non-admin', roleId: role!.id })
        .returning()
      userIds.push(user!.id)
      const token = await sessionToken(app, user!.id, user!.sessionVersion)

      for (const route of routes) {
        const [method, url] = route.split(' ') as [string, string]
        const res = await app.inject({
          method: method as 'GET',
          url: url.replace(/:[A-Za-z]+\b/g, FAKE_ID),
          cookies: { vana_session: token },
          ...(WITH_BODY.has(method) ? { payload: {} } : {}),
        })
        tested++
        if (res.statusCode === 403 && !(EXPECTED_403.has(route) && res.body.includes(EXPECTED_403.get(route)!.split(':')[0]!))) failures.push(`${route} [${key}] -> 403 ${JSON.stringify(res.json()?.error ?? res.body).slice(0, 160)}`)
      }
    }
    console.info(`feature routes tested as non-admin: ${tested}`)
    console.info(`external requests blocked: ${[...new Set(blocked)].join(', ') || 'none'}`)
    expect(tested).toBeGreaterThan(100)
    expect(failures).toEqual([])
  }, 300_000)
})
