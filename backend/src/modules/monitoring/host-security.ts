import { eq, sql } from 'drizzle-orm'
import { db } from '../../shared/db/client.js'
import { dashboardConfig } from '../../shared/db/schema/index.js'
import { ensureAlertRule, raiseAlert } from '../../shared/lib/alerting.js'
import { tl, tr } from '../../shared/lib/i18n.js'
import type { HostMetricsIngestBody, HostSecuritySettings } from './schema.js'

// Security alerts raised from the host collector's extra fields: a first-seen SSH login (user, ip),
// a first-seen listening port, and outbound traffic over a threshold per hour. What was already
// seen lives in one dashboard_config row; the threshold is a second one, edited in Settings.

const STATE_KEY = 'host_security.state'
const SETTINGS_KEY = 'host_security.settings'
const HOUR_MS = 60 * 60 * 1000
const GIB = 1024 ** 3
// shortcut: the known sets only grow, capped here so a noisy host cannot bloat the row; revisit if it is ever hit.
const MAX_KNOWN = 1000

const DEFAULT_SETTINGS: HostSecuritySettings = { egressGiBPerHour: 1 }

interface HostSecurityState {
  // undefined = never learned yet: the first payload that carries the field only learns, with no alert.
  sshPairs?: string[]
  ports?: string[]
  tx?: { lastBytes: number; samples: { at: number; delta: number }[]; lastAlertAt?: number }
}

export async function getHostSecuritySettings(): Promise<HostSecuritySettings> {
  const [row] = await db.select().from(dashboardConfig).where(eq(dashboardConfig.key, SETTINGS_KEY))
  return { ...DEFAULT_SETTINGS, ...(row?.value as Partial<HostSecuritySettings> | undefined) }
}

export async function setHostSecuritySettings(input: HostSecuritySettings): Promise<HostSecuritySettings> {
  await db
    .insert(dashboardConfig)
    .values({ key: SETTINGS_KEY, value: input })
    .onConflictDoUpdate({ target: [dashboardConfig.tenantId, dashboardConfig.key], set: { value: sql`excluded.value`, updatedAt: new Date() } })
  return input
}

async function loadState(): Promise<HostSecurityState> {
  const [row] = await db.select().from(dashboardConfig).where(eq(dashboardConfig.key, STATE_KEY))
  return (row?.value as HostSecurityState | undefined) ?? {}
}

async function saveState(state: HostSecurityState): Promise<void> {
  await db
    .insert(dashboardConfig)
    .values({ key: STATE_KEY, value: state })
    .onConflictDoUpdate({ target: [dashboardConfig.tenantId, dashboardConfig.key], set: { value: sql`excluded.value`, updatedAt: new Date() } })
}

const formatAt = (iso: string) => `${new Date(iso).toISOString().replace('T', ' ').slice(0, 16)} UTC`

/** Runs the three rules over one ingest. Alerts are raised before the state is saved: a failure
 *  in between repeats the alert next minute (same message, deduplicated) instead of losing it. */
// Loopback and tailnet listeners change port on every restart (Tailscale picks a random one) and are
// not reachable from the internet, so only wildcard and public binds count as a new open port.
export function isExposedPort(bind: string): boolean {
  const host = bind.slice(0, bind.lastIndexOf(':'))
  if (host.includes('%')) return false
  if (/^(127\.|\[?::1\]?$|\[?::ffff:127\.)/.test(host)) return false
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)) return false
  return true
}

export async function checkHostSecurity(input: Pick<HostMetricsIngestBody, 'sshLogins' | 'listeningPorts' | 'netTxBytes'>, now = new Date()): Promise<void> {
  const { sshLogins, listeningPorts, netTxBytes } = input
  if (sshLogins === undefined && listeningPorts === undefined && netTxBytes === undefined) return

  const state = await loadState()

  if (sshLogins !== undefined) {
    const known = new Set(state.sshPairs ?? [])
    const firstRun = state.sshPairs === undefined
    for (const login of sshLogins) {
      const pair = `${login.user}@${login.ip}`
      if (known.has(pair)) continue
      if (!firstRun) {
        const ruleId = await ensureAlertRule('host.ssh_login', tr('alerts.rules.hostSshLogin'), 'warning')
        await raiseAlert(ruleId, tl('alerts.jobs.hostSshLogin', { user: login.user, ip: login.ip, at: formatAt(login.at) }), {
          severity: 'warning',
          dedupeOnMessage: true,
          url: '/system-health',
        })
      }
      known.add(pair)
    }
    state.sshPairs = [...known].slice(-MAX_KNOWN)
  }

  if (listeningPorts !== undefined) {
    const known = new Set(state.ports ?? [])
    const firstRun = state.ports === undefined
    const added = listeningPorts.filter(isExposedPort).filter((p) => !known.has(p))
    if (!firstRun && added.length > 0) {
      const ruleId = await ensureAlertRule('host.new_port', tr('alerts.rules.hostNewPort'), 'critical')
      await raiseAlert(ruleId, tl('alerts.jobs.hostNewPort', { ports: added.join(', ') }), {
        severity: 'critical',
        dedupeOnMessage: true,
        url: '/system-health',
      })
    }
    for (const p of added) known.add(p)
    state.ports = [...known].slice(-MAX_KNOWN)
  }

  if (netTxBytes !== undefined) {
    const nowMs = now.getTime()
    const prev = state.tx
    const samples = (prev?.samples ?? []).filter((s) => s.at > nowMs - HOUR_MS)
    // A smaller counter than before means a reboot or a reset: that interval is ignored.
    if (prev && netTxBytes >= prev.lastBytes) samples.push({ at: nowMs, delta: netTxBytes - prev.lastBytes })
    let lastAlertAt = prev?.lastAlertAt
    const sentBytes = samples.reduce((sum, s) => sum + s.delta, 0)
    const { egressGiBPerHour } = await getHostSecuritySettings()
    if (sentBytes > egressGiBPerHour * GIB && (lastAlertAt === undefined || nowMs - lastAlertAt >= HOUR_MS)) {
      const ruleId = await ensureAlertRule('host.egress', tr('alerts.rules.hostEgress'), 'warning')
      await raiseAlert(ruleId, tl('alerts.jobs.hostEgress', { sent: (sentBytes / GIB).toFixed(2), limit: egressGiBPerHour }), {
        severity: 'warning',
        url: '/system-health',
      })
      lastAlertAt = nowMs
    }
    state.tx = { lastBytes: netTxBytes, samples, lastAlertAt }
  }

  await saveState(state)
}
