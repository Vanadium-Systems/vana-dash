import type { FastifyInstance, FastifyReply } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { config } from '../../shared/config.js'
import { getCompanyTimeZone } from '../../shared/lib/company.js'
import { trFor, type TrKey } from '../../shared/lib/i18n.js'
import { isLocale, LOCALES, type Locale } from '../../shared/lib/locale.js'
import { runAsTenant } from '../../shared/lib/tenancy.js'
import { embedContentSecurityPolicy } from './embed.js'
import { resolveEmbed } from './embed-service.js'
import { EmbedBookingBodySchema, EmbedPageQuerySchema, EmbedParamsSchema, SlotsQuerySchema } from './schema.js'
import * as service from './service.js'

// The booking picker inside an <iframe> on a client's site. The page comes from here, not from the
// SPA, because its CSP (frame-ancestors) depends on the company's allowlist. The token in the path
// is public: it opens only the free slots and the booking form (docs-internal/booking-embed-v2.md).

const STRING_KEYS = [
  'title', 'loading', 'noSlots', 'dayLabel', 'timeLabel', 'zoneLabel', 'companyZone', 'formTitle', 'change', 'name', 'email', 'company',
  'topic', 'consent', 'submit', 'submitting', 'close', 'doneTitle', 'doneBody', 'errorSlotTaken', 'errorDailyCap', 'errorValidation', 'errorGeneric',
] as const

function pageStrings(locale: Locale): Record<string, string> {
  return Object.fromEntries(STRING_KEYS.map((key) => [key, trFor(locale, `bookingEmbed.${key}` as TrKey)]))
}

// JSON inside a <script type="application/json"> block: `<` is escaped so no string can close the tag.
const jsonForHtml = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')

export function renderEmbedPage(input: { token: string; locale: Locale; companyZone: string; allowedOrigins: string[] }): string {
  const pageConfig = {
    token: input.token,
    locale: input.locale,
    companyZone: input.companyZone,
    allowedOrigins: input.allowedOrigins,
    strings: Object.fromEntries(LOCALES.map((locale) => [locale, pageStrings(locale)])),
  }
  return `<!doctype html>
<html lang="${input.locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${pageStrings(input.locale).title}</title>
<link rel="stylesheet" href="/embed/picker.css">
</head>
<body>
<div id="app"></div>
<script type="application/json" id="vana-config">${jsonForHtml(pageConfig)}</script>
<script src="/embed/picker.js"></script>
</body>
</html>`
}

export async function bookingEmbedRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>()

  // Same stable string codes as the server-to-server routes.
  const errorHandler = (error: Error & { validation?: unknown }, _req: unknown, reply: FastifyReply) => {
    // eslint-disable-next-line no-restricted-syntax -- contract with the embed picker (/embed/picker.js)
    if (error.validation) return reply.code(422).send({ success: false, error: 'validation' })
    throw error
  }
  const notFound = (reply: FastifyReply) => reply.code(404).send({ success: false })

  server.get(
    '/api/public/booking-embed/:token/page',
    { config: { rateLimit: { max: 120, timeWindow: '1 minute' } }, schema: { params: EmbedParamsSchema, querystring: EmbedPageQuerySchema }, errorHandler },
    async (req, reply) => {
      const embed = await resolveEmbed(req.params.token)
      if (!embed) return notFound(reply)
      const locale = req.query.lang && isLocale(req.query.lang) ? req.query.lang : config.defaultLocale
      const companyZone = await runAsTenant(embed.tenantId, () => getCompanyTimeZone())
      // Overrides the app-wide headers: this is the one document meant to sit in someone else's frame.
      reply.removeHeader('x-frame-options')
      return reply
        .header('content-security-policy', embedContentSecurityPolicy(embed.allowedOrigins))
        .header('cache-control', 'no-store')
        .type('text/html; charset=utf-8')
        .send(renderEmbedPage({ token: req.params.token, locale, companyZone, allowedOrigins: embed.allowedOrigins }))
    },
  )

  server.get(
    '/api/public/booking-embed/:token/slots',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, schema: { params: EmbedParamsSchema, querystring: SlotsQuerySchema }, errorHandler },
    async (req, reply) => {
      const embed = await resolveEmbed(req.params.token)
      if (!embed) return notFound(reply)
      return { success: true, data: await runAsTenant(embed.tenantId, () => service.getAvailableSlots(req.query.days)) }
    },
  )

  server.post(
    '/api/public/booking-embed/:token/book',
    { bodyLimit: 16 * 1024, config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, schema: { params: EmbedParamsSchema, body: EmbedBookingBodySchema }, errorHandler },
    async (req, reply) => {
      const embed = await resolveEmbed(req.params.token)
      if (!embed) return notFound(reply)
      // Honeypot: a bot fills the hidden field; it gets a success that books nothing.
      if (req.body.website) return reply.code(201).send({ success: true, data: { bookingId: null, start: req.body.start.toISOString() } })
      try {
        return reply.code(201).send({ success: true, data: await runAsTenant(embed.tenantId, () => service.createPublicBooking(req.body)) })
      } catch (err) {
        // eslint-disable-next-line no-restricted-syntax -- same contract with the embed picker
        if (err instanceof service.BookingError) return reply.code(err.status).send({ success: false, error: err.code })
        throw err
      }
    },
  )
}
