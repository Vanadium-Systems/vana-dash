import { eq, sql } from 'drizzle-orm'
import { getOwnerTenantId, runAsTenant } from '../shared/lib/tenancy.js'
import { db } from '../shared/db/client.js'
import { dashboardConfig } from '../shared/db/schema/index.js'
import cron from '../shared/lib/cron.js'
import { ensureAlertRule, raiseAlert } from '../shared/lib/alerting.js'
import { getSeenHosts, KNOWN_SUFFIXES, matchesSuffix, normalizeHost } from '../shared/lib/egress-watch.js'
import { tl, tr } from '../shared/lib/i18n.js'
import { getLiveKitConfig } from '../shared/lib/livekit.js'
import { listOutreachMailboxes } from '../modules/email/outreach-mailboxes-service.js'
import { listPlatforms } from '../modules/platforms/service.js'
import { listProviderSettings } from '../modules/assistant/providers/index.js'

// Second half of E15 (docs-internal/E15_IESIRI.md): one warning per hostname the backend resolved
// that is not in the built-in list nor in the settings (LiveKit, outreach SMTP/IMAP, platforms,
// AI providers). Observation only. Domains already alerted live in one dashboard_config row.

const CRON_EXPR = '*/10 * * * *'
const STATE_KEY = 'egress.known_hosts'
// shortcut: the list only grows, capped so a noisy backend cannot bloat the row; revisit if it is ever hit.
const MAX_KNOWN = 1000

export function startEgressWatchJob(): void {
  cron.schedule(CRON_EXPR, () => {
    void runAsTenant(getOwnerTenantId(), () => checkEgressHosts()).catch((err) => console.error('[egress-watch] failed:', err))
  })
  console.log(`[egress-watch] Scheduled (${CRON_EXPR})`)
}

function hostOf(value: string | null | undefined): string | null {
  const text = value?.trim()
  if (!text) return null
  try {
    return normalizeHost(new URL(text.includes('://') ? text : `https://${text}`).hostname)
  } catch {
    return null
  }
}

// shortcut: settings are re-read on every run (four small queries every 10 minutes), no cache.
export async function getSettingsHosts(): Promise<string[]> {
  const [livekit, platforms, mailboxes, providers] = await Promise.all([
    getLiveKitConfig(),
    listPlatforms(),
    listOutreachMailboxes(),
    listProviderSettings(),
  ])
  const values = [
    livekit?.url,
    ...platforms.map((p) => p.apiUrl),
    ...mailboxes.flatMap((m) => [m.smtpHost, m.imapHost]),
    ...providers.map((p) => p.effectiveBaseUrl),
  ]
  return values.map(hostOf).filter((host): host is string => host !== null)
}

export async function checkEgressHosts(): Promise<void> {
  const [row] = await db.select().from(dashboardConfig).where(eq(dashboardConfig.key, STATE_KEY))
  const known = new Set((row?.value as string[] | undefined) ?? [])
  const fromSettings = await getSettingsHosts()

  const fresh = [...getSeenHosts()].filter((host) => !known.has(host) && !matchesSuffix(host, KNOWN_SUFFIXES) && !matchesSuffix(host, fromSettings))
  if (fresh.length === 0) return

  // Alerts first, state after: a failure in between repeats the alert next run (same message, deduplicated).
  for (const host of fresh) {
    const ruleId = await ensureAlertRule('host.egress_domain', tr('alerts.rules.hostEgressDomain'), 'warning')
    await raiseAlert(ruleId, tl('alerts.jobs.hostEgressDomain', { host }), { severity: 'warning', dedupeOnMessage: true, url: '/system-health' })
    known.add(host)
  }
  await db
    .insert(dashboardConfig)
    .values({ key: STATE_KEY, value: [...known].slice(-MAX_KNOWN) })
    .onConflictDoUpdate({ target: [dashboardConfig.tenantId, dashboardConfig.key], set: { value: sql`excluded.value`, updatedAt: new Date() } })
}
