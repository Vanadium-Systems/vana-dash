import cron from '../shared/lib/cron.js'
import { forEachTenant } from '../shared/lib/tenant-loop.js'
import { classifyPendingThreads, isEmailAiConfigured } from '../modules/email/email-ai-service.js'

// Email that has no AI category yet. A run goes on until nothing is left, which on the first one
// can take hours on a CPU model, so a tick that finds it still working does nothing.
const CRON_EXPR = '*/10 * * * *'
let running = false

export function startEmailClassifyJob(): void {
  if (!isEmailAiConfigured()) return
  cron.schedule(CRON_EXPR, () => {
    if (running) return
    running = true
    void forEachTenant(async () => {
      const done = await classifyPendingThreads()
      if (done > 0) console.log(`[email-classify] classified ${done} threads`)
    })
      .catch((err) => console.error('[email-classify] failed:', err))
      .finally(() => {
        running = false
      })
  })
  console.log(`[email-classify] Scheduled (${CRON_EXPR})`)
}
