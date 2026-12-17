/**
 * Integration test, real pg (test/setup.ts): one warning per unknown resolved domain, nothing for
 * the built-in list, the settings or a domain already alerted.
 */
import { inArray, eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../shared/db/client.js'
import { alertRules, alerts, dashboardConfig, platforms } from '../shared/db/schema/index.js'
import { getSeenHosts } from '../shared/lib/egress-watch.js'

vi.mock('../shared/lib/email.js', () => ({ sendAlertEmail: vi.fn() }))
vi.mock('../shared/lib/push.js', () => ({ notifyPush: vi.fn() }))

const { checkEgressHosts } = await import('./egress-watch.js')

const RULE_KEY = 'host.egress_domain'
const PLATFORM_NAME = 'egress-watch-test'

async function wipe() {
  const rules = await db.select({ id: alertRules.id }).from(alertRules).where(eq(alertRules.metricKey, RULE_KEY))
  if (rules.length) await db.delete(alerts).where(inArray(alerts.ruleId, rules.map((r) => r.id)))
  await db.delete(alertRules).where(eq(alertRules.metricKey, RULE_KEY))
  await db.delete(dashboardConfig).where(eq(dashboardConfig.key, 'egress.known_hosts'))
  await db.delete(platforms).where(eq(platforms.name, PLATFORM_NAME))
  getSeenHosts().clear()
}

async function raised() {
  const rules = await db.select({ id: alertRules.id }).from(alertRules).where(eq(alertRules.metricKey, RULE_KEY))
  if (rules.length === 0) return []
  return db.select().from(alerts).where(inArray(alerts.ruleId, rules.map((r) => r.id)))
}

beforeEach(wipe)
afterAll(wipe)

describe('checkEgressHosts', () => {
  it('a new domain raises one warning, the next run raises nothing', async () => {
    getSeenHosts().add('c2.evil-example.com')
    await checkEgressHosts()
    const first = await raised()
    expect(first).toHaveLength(1)
    expect(first[0]!.severity).toBe('warning')
    expect(first[0]!.message).toContain('c2.evil-example.com')

    await checkEgressHosts()
    expect(await raised()).toHaveLength(1)
  })

  it('built-in list and look-alikes', async () => {
    getSeenHosts().add('api.anaf.ro')
    getSeenHosts().add('acct.eu.r2.cloudflarestorage.com')
    await checkEgressHosts()
    expect(await raised()).toHaveLength(0)

    getSeenHosts().add('evilanaf.ro')
    await checkEgressHosts()
    expect(await raised()).toHaveLength(1)
  })

  it('a domain from the settings raises nothing', async () => {
    await db.insert(platforms).values({ name: PLATFORM_NAME, type: 'generic', apiUrl: 'https://app.platform-from-settings.example/api', apiKeyEnc: 'x' })
    getSeenHosts().add('app.platform-from-settings.example')
    await checkEgressHosts()
    expect(await raised()).toHaveLength(0)
  })
})
