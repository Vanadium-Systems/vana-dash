import jwt from '@fastify/jwt'
import rateLimit from '@fastify/rate-limit'
import Fastify from 'fastify'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { accessRoutes } from './modules/access/routes.js'
import { accountingRoutes } from './modules/accounting/routes.js'
import { alertsRoutes } from './modules/alerts/routes.js'
import { archiveRoutes } from './modules/archive/routes.js'
import { assetsRoutes } from './modules/assets/routes.js'
import { assistantRoutes } from './modules/assistant/routes.js'
import { overviewRoutes } from './modules/overview/routes.js'
import { settingsRoutes } from './modules/settings/routes.js'
import { authRoutes, passwordRoutes, SESSION_COOKIE } from './modules/auth/routes.js'
import { auditRoutes } from './modules/audit/routes.js'
import { calendarRoutes } from './modules/calendar/routes.js'
import { bookingRoutes } from './modules/booking/routes.js'
import { callsRoutes } from './modules/calls/routes.js'
import { chatRoutes } from './modules/chat/routes.js'
// Ref adapters for objects shared into Mesaje: each module registers its own type.
import './modules/archive/refs.js'
import './modules/calendar/refs.js'
import './modules/calls/refs.js'
import './modules/email/refs.js'
import './modules/invoicing/refs.js'
import './modules/notes/refs.js'
import './modules/prospects/refs.js'
import { contractsRoutes } from './modules/contracts/routes.js'
import { supportRoutes } from './modules/support/routes.js'
import { apiTokensRoutes } from './modules/api-tokens/routes.js'
import { cryptoRoutes } from './modules/crypto/routes.js'
import { emailDraftsRoutes } from './modules/email/drafts-routes.js'
import { emailImagesRoutes } from './modules/email/images-routes.js'
import { emailInboundRoutes } from './modules/email/inbound-routes.js'
import { emailOrganizeRoutes } from './modules/email/organize-routes.js'
import { emailMeRoutes } from './modules/email/me-routes.js'
import { emailRoutes } from './modules/email/routes.js'
import { mcpProposalRoutes } from './modules/email/mcp-proposal-routes.js'
import { emailSequencesRoutes } from './modules/email/sequences-routes.js'
import { emailSettingsRoutes } from './modules/email/settings-routes.js'
import { emailOutreachMailboxesRoutes } from './modules/email/outreach-mailboxes-routes.js'
import { financialsRoutes } from './modules/financials/routes.js'
import { paymentRoutes } from './modules/invoicing/payments.js'
import { invoicingRoutes } from './modules/invoicing/routes.js'
import { jeffbotRoutes } from './modules/jeffbot/routes.js'
import { metricRoutes } from './modules/metrics/routes.js'
import { monitoringRoutes } from './modules/monitoring/routes.js'
import { sentryWebhookRoutes } from './modules/webhooks/sentry-routes.js'
import { vanagreenAlertRoutes } from './modules/webhooks/vanagreen-routes.js'
import { vanagreenIngestRoutes } from './modules/vanagreen-ingest/routes.js'
import { notesRoutes } from './modules/notes/routes.js'
import { notificationsRoutes } from './modules/notifications/routes.js'
import { planRoutes } from './modules/plan/routes.js'
import { platformRoutes } from './modules/platforms/routes.js'
import { pricingRoutes } from './modules/pricing/routes.js'
import { prospectsRoutes } from './modules/prospects/routes.js'
import { prospectCrmRoutes } from './modules/prospects/crm-routes.js'
import { prospectVoiceNotesRoutes } from './modules/prospects/voice-notes-routes.js'
import { prospectTeamRoutes } from './modules/prospects/team-routes.js'
import { prospectHealthRoutes } from './modules/prospects/health-routes.js'
import { prospectSavedRoutes } from './modules/prospects/views-routes.js'
import { prospectPipelineRoutes } from './modules/prospects/pipeline-routes.js'
import { snippetsRoutes } from './modules/snippets/routes.js'
import { pushRoutes } from './modules/push/routes.js'
import { reconciliationRoutes } from './modules/reconciliation/routes.js'
import { reportsRoutes } from './modules/reports/routes.js'
import { searchRoutes } from './modules/search/routes.js'
import { metaRoutes } from './modules/meta/routes.js'
import { mcpRoutes } from './modules/mcp/routes.js'
import { teamRoutes } from './modules/team/routes.js'
import { tendersRoutes } from './modules/tenders/routes.js'
import { tenantsRoutes } from './modules/tenants/routes.js'
import { wishlistRoutes } from './modules/wishlist/routes.js'
import { config } from './shared/config.js'
import { errorHandler, notFoundHandler } from './shared/lib/http-error.js'
import { authPlugin } from './shared/middleware/auth.js'
import { featureGuardPlugin } from './shared/middleware/feature-guard.js'
import { cookiePlugin } from './shared/plugins/cookie.js'
import { securityHeadersPlugin } from './shared/plugins/security-headers.js'

export async function buildServer() {
  const app = Fastify({
    // Under Vitest only errors: the suite makes thousands of requests, and one line for each hid the failures.
    logger: process.env.VITEST
      ? { level: 'error' }
      : config.isProduction
      ? true
      : { transport: { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss' } } },
    // Default Fastify (1MB) e prea mic pt. atașamente email (base64 în body JSON,
    // modules/email) — single user autentificat, nu API public, risc de abuz redus.
    bodyLimit: 20 * 1024 * 1024,
    // Backend nu e expus direct (fără port publicat în docker-compose), singurul hop e
    // Caddy pe rețeaua internă — trustProxy=true e sigur și necesar ca request.ip (folosit
    // de rate-limit) să reflecte clientul real, nu IP-ul containerului Caddy pentru toate
    // cererile deodată (altfel rate-limit-ul devine un singur bucket global, nu per-client).
    trustProxy: true,
  })

  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)

  app.setErrorHandler(errorHandler)
  app.setNotFoundHandler(notFoundHandler)

  await app.register(securityHeadersPlugin, { origin: config.frontendOrigin })
  await app.register(cookiePlugin)
  await app.register(jwt, {
    secret: config.jwtSecret,
    cookie: { cookieName: SESSION_COOKIE, signed: false },
    // We only ever sign HS256 with exp and sid; anything else is refused even when the key matches.
    verify: { algorithms: ['HS256'], requiredClaims: ['exp', 'sid'] },
  })
  // 300/min global era prea strâns: single user, dar pe mai multe device-uri simultan
  // (laptop + APK telefon, același IP) — poll-urile independente (unread-counts
  // /15s, alerts /60s, thread /30s) plus navigare activă (fiecare pagină pornește ~10 query-uri
  // în paralel) treceau de prag, cu 429 pe TOATE rutele deodată (bucket comun). Incident
  // 2026-08-27: 429-uri în serie pe email + metrics + financials + auth/me. Ridicat la 900/min.
  // A personal API token also gets its own budget, keyed on the verified token (see `authenticate`):
  // keying here, before the token is checked, would let a random Bearer value open a fresh bucket.
  await app.register(rateLimit, { max: 900, timeWindow: '1 minute' })
  await app.register(authPlugin)
  // După authPlugin: hook-ul lui mută `authenticate` în preValidation, iar guard-ul trebuie
  // să vadă astea ca să știe care rute sunt autentificate.
  await app.register(featureGuardPlugin)

  app.get('/health', async () => ({ status: 'ok' }))

  // CSP violation reports from the Report-Only header (Caddyfile). One short log line per report,
  // read back before switching the header to enforcing; the page URL keeps only its path.
  app.addContentTypeParser(['application/csp-report', 'application/reports+json'], { parseAs: 'string', bodyLimit: 16_384 }, (_req, body, done) => {
    try {
      done(null, JSON.parse(body as string))
    } catch {
      done(null, null)
    }
  })
  app.post('/api/csp-report', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, bodyLimit: 16_384 }, async (request, reply) => {
    const body = request.body as { 'csp-report'?: Record<string, unknown> } | { body?: Record<string, unknown> }[] | null
    const reports = Array.isArray(body) ? body.map((r) => r.body ?? {}) : body?.['csp-report'] ? [body['csp-report']] : []
    for (const r of reports.slice(0, 10)) {
      const page = String(r['document-uri'] ?? r.documentURL ?? '')
      app.log.warn({
        csp: {
          directive: String(r['violated-directive'] ?? r.effectiveDirective ?? '').slice(0, 100),
          blocked: String(r['blocked-uri'] ?? r.blockedURL ?? '').slice(0, 200),
          page: page.replace(/^https?:\/\/[^/]+/, '').split('?')[0]!.slice(0, 200),
        },
      }, 'csp violation')
    }
    return reply.code(204).send()
  })

  await app.register(authRoutes)
  await app.register(passwordRoutes)
  await app.register(accessRoutes)
  await app.register(auditRoutes)
  await app.register(teamRoutes)
  await app.register(chatRoutes)
  await app.register(platformRoutes)
  await app.register(metricRoutes)
  await app.register(accountingRoutes)
  await app.register(invoicingRoutes)
  await app.register(paymentRoutes)
  await app.register(reconciliationRoutes)
  await app.register(financialsRoutes)
  await app.register(pricingRoutes)
  await app.register(prospectsRoutes)
  await app.register(prospectCrmRoutes)
  await app.register(prospectVoiceNotesRoutes)
  await app.register(prospectTeamRoutes)
  await app.register(prospectHealthRoutes)
  await app.register(prospectSavedRoutes)
  await app.register(prospectPipelineRoutes)
  await app.register(notificationsRoutes)
  await app.register(snippetsRoutes)
  await app.register(emailRoutes)
  await app.register(mcpProposalRoutes)
  await app.register(emailImagesRoutes)
  await app.register(emailInboundRoutes)
  await app.register(emailOrganizeRoutes)
  await app.register(emailMeRoutes)
  await app.register(emailDraftsRoutes)
  await app.register(emailSequencesRoutes)
  await app.register(emailSettingsRoutes)
  await app.register(emailOutreachMailboxesRoutes)
  await app.register(monitoringRoutes)
  await app.register(sentryWebhookRoutes)
  await app.register(vanagreenAlertRoutes)
  await app.register(vanagreenIngestRoutes)
  await app.register(archiveRoutes)
  await app.register(calendarRoutes)
  await app.register(bookingRoutes)
  await app.register(callsRoutes)
  await app.register(contractsRoutes)
  await app.register(supportRoutes)
  await app.register(apiTokensRoutes)
  await app.register(notesRoutes)
  await app.register(wishlistRoutes)
  await app.register(planRoutes)
  await app.register(alertsRoutes)
  await app.register(reportsRoutes)
  await app.register(pushRoutes)
  await app.register(assistantRoutes)
  await app.register(cryptoRoutes)
  await app.register(jeffbotRoutes)
  await app.register(assetsRoutes)
  await app.register(settingsRoutes)
  await app.register(overviewRoutes)
  await app.register(tendersRoutes)
  await app.register(tenantsRoutes)
  await app.register(searchRoutes)
  await app.register(metaRoutes)
  await app.register(mcpRoutes)

  return app
}
