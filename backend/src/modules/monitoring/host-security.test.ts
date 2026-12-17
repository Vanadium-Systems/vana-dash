/**
 * Integration test, real pg (test/setup.ts): the three host security rules over successive
 * ingests (first-seen SSH login, first-seen listening port, outbound traffic per hour).
 */
import { inArray } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../shared/db/client.js'
import { alertRules, alerts, dashboardConfig } from '../../shared/db/schema/index.js'
import { HostMetricsIngestSchema } from './schema.js'

vi.mock('../../shared/lib/email.js', () => ({ sendAlertEmail: vi.fn() }))
vi.mock('../../shared/lib/push.js', () => ({ notifyPush: vi.fn() }))

const { checkHostSecurity, setHostSecuritySettings } = await import('./host-security.js')

const RULE_KEYS = ['host.ssh_login', 'host.new_port', 'host.egress']
const GIB = 1024 ** 3
const T0 = new Date('2026-12-17T10:00:00Z')
const minutes = (n: number) => new Date(T0.getTime() + n * 60_000)
const login = (user: string, ip: string) => ({ user, ip, at: '2026-12-17T09:59:30Z' })

async function alertsFor(key: string) {
  const rules = await db.select({ id: alertRules.id, metricKey: alertRules.metricKey }).from(alertRules).where(inArray(alertRules.metricKey, RULE_KEYS))
  const ids = rules.filter((r) => r.metricKey === key).map((r) => r.id)
  if (ids.length === 0) return []
  return (await db.select().from(alerts)).filter((a) => ids.includes(a.ruleId))
}

beforeEach(async () => {
  const rules = await db.select({ id: alertRules.id }).from(alertRules).where(inArray(alertRules.metricKey, RULE_KEYS))
  if (rules.length) await db.delete(alerts).where(inArray(alerts.ruleId, rules.map((r) => r.id)))
  await db.delete(alertRules).where(inArray(alertRules.metricKey, RULE_KEYS))
  await db.delete(dashboardConfig).where(inArray(dashboardConfig.key, ['host_security.state', 'host_security.settings']))
})

describe('payload', () => {
  it('accepts an old collector payload and one with the new fields', () => {
    const base = { host: 'dash', cpu_pct: 1, ram_pct: 2, disk_pct: 3, containers: {} }
    expect(HostMetricsIngestSchema.safeParse(base).success).toBe(true)
    expect(
      HostMetricsIngestSchema.safeParse({ ...base, sshLogins: [login('stefan', '100.1.1.1')], listeningPorts: ['0.0.0.0:22'], netTxBytes: 5 }).success,
    ).toBe(true)
  })
})

describe('ssh logins', () => {
  it('the first ingest only learns, a new (user, ip) pair alerts once, a known one never again', async () => {
    await checkHostSecurity({ sshLogins: [login('stefan', '100.1.1.1')] }, minutes(0))
    expect(await alertsFor('host.ssh_login')).toHaveLength(0)

    await checkHostSecurity({ sshLogins: [login('stefan', '100.1.1.1')] }, minutes(1))
    expect(await alertsFor('host.ssh_login')).toHaveLength(0)

    await checkHostSecurity({ sshLogins: [login('stefan', '203.0.113.9')] }, minutes(2))
    const found = await alertsFor('host.ssh_login')
    expect(found).toHaveLength(1)
    expect(found[0]!.severity).toBe('warning')
    expect(found[0]!.message).toContain('stefan')
    expect(found[0]!.message).toContain('203.0.113.9')

    // the same login is still in the next minute's "last 2 minutes" window
    await checkHostSecurity({ sshLogins: [login('stefan', '203.0.113.9')] }, minutes(3))
    expect(await alertsFor('host.ssh_login')).toHaveLength(1)
  })

  it('an ingest without the field (old collector) changes nothing and does not count as the first run', async () => {
    await checkHostSecurity({}, minutes(0))
    await checkHostSecurity({ sshLogins: [login('stefan', '100.1.1.1')] }, minutes(1))
    expect(await alertsFor('host.ssh_login')).toHaveLength(0)
  })
})

describe('listening ports', () => {
  it('the first ingest only learns, a new port alerts as critical once', async () => {
    await checkHostSecurity({ listeningPorts: ['0.0.0.0:22', '0.0.0.0:443'] }, minutes(0))
    expect(await alertsFor('host.new_port')).toHaveLength(0)

    await checkHostSecurity({ listeningPorts: ['0.0.0.0:22', '0.0.0.0:443', '0.0.0.0:4444'] }, minutes(1))
    const found = await alertsFor('host.new_port')
    expect(found).toHaveLength(1)
    expect(found[0]!.severity).toBe('critical')
    expect(found[0]!.message).toContain('0.0.0.0:4444')

    await checkHostSecurity({ listeningPorts: ['0.0.0.0:22', '0.0.0.0:443', '0.0.0.0:4444'] }, minutes(2))
    expect(await alertsFor('host.new_port')).toHaveLength(1)
  })
})

describe('outbound traffic', () => {
  it('sums the differences over the last hour and alerts once per hour above the threshold', async () => {
    await checkHostSecurity({ netTxBytes: 10 * GIB }, minutes(0))
    await checkHostSecurity({ netTxBytes: 10.4 * GIB }, minutes(1))
    expect(await alertsFor('host.egress')).toHaveLength(0)

    await checkHostSecurity({ netTxBytes: 11 * GIB }, minutes(2)) // 1.0 GiB in total: not above
    expect(await alertsFor('host.egress')).toHaveLength(0)

    await checkHostSecurity({ netTxBytes: 11.5 * GIB }, minutes(3))
    const found = await alertsFor('host.egress')
    expect(found).toHaveLength(1)
    expect(found[0]!.severity).toBe('warning')

    // still above the threshold, but not an hour later yet
    await checkHostSecurity({ netTxBytes: 12 * GIB }, minutes(4))
    expect(await alertsFor('host.egress')).toHaveLength(1)
  })

  it('a counter that went down (reboot) is ignored for that interval', async () => {
    await checkHostSecurity({ netTxBytes: 500 * GIB }, minutes(0))
    await checkHostSecurity({ netTxBytes: 1 * GIB }, minutes(1))
    expect(await alertsFor('host.egress')).toHaveLength(0)
    await checkHostSecurity({ netTxBytes: 1.2 * GIB }, minutes(2))
    expect(await alertsFor('host.egress')).toHaveLength(0)
  })

  it('uses the threshold edited in Settings', async () => {
    await setHostSecuritySettings({ egressGiBPerHour: 0.1 })
    await checkHostSecurity({ netTxBytes: 10 * GIB }, minutes(0))
    await checkHostSecurity({ netTxBytes: 10.2 * GIB }, minutes(1))
    expect(await alertsFor('host.egress')).toHaveLength(1)
  })
})

describe('isExposedPort', () => {
  it('ignores loopback and tailnet listeners, keeps wildcard and public binds', async () => {
    const { isExposedPort } = await import('./host-security.js')
    expect(isExposedPort('0.0.0.0:443')).toBe(true)
    expect(isExposedPort('[::]:22')).toBe(true)
    expect(isExposedPort('203.0.113.7:8080')).toBe(true)
    expect(isExposedPort('127.0.0.1:33511')).toBe(false)
    expect(isExposedPort('[::1]:5432')).toBe(false)
    expect(isExposedPort('100.118.201.102%tailscale0:58778')).toBe(false)
    expect(isExposedPort('[fd7a:115c:a1e0::e33a:c967]%tailscale0:41384')).toBe(false)
    expect(isExposedPort('100.81.214.44:8080')).toBe(false)
  })
})
