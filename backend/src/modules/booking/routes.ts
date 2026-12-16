import type { FastifyInstance, FastifyReply } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { config } from '../../shared/config.js'
import { requireIngestToken } from '../../shared/middleware/auth.js'
import {
  BlockBodySchema,
  DateOverrideBodySchema,
  DateParamsSchema,
  BookingSettingsSchema,
  EmbedSettingsBodySchema,
  IdParamsSchema,
  PublicBookingBodySchema,
  PublicCancelBodySchema,
  RangeQuerySchema,
  SlotsQuerySchema,
} from './schema.js'
import * as service from './service.js'
import { bookingEmbedRoutes } from './embed-routes.js'
import * as embed from './embed-service.js'
import { tr } from '../../shared/lib/i18n.js'
import { fail } from '../../shared/lib/http-error.js'

// Rutele publice le cheamă doar Function-ul din vana-site, server-to-server (Turnstile e verificat
// acolo), cu X-Booking-Token. Browserul nu ajunge la ele: CORS-ul rămâne cel al aplicației.

// The public routes keep the bare string code (`slot_taken`, `validation`...): the Function in vana-site
// reads `error` as a string and translates it, so the object form waits for a change on its side.
function sendBookingError(reply: FastifyReply, err: unknown) {
  // eslint-disable-next-line no-restricted-syntax -- contract with vana-site/functions/api/booking.ts
  if (err instanceof service.BookingError) return reply.code(err.status).send({ success: false, error: err.code })
  throw err
}

export async function bookingRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>()
  await app.register(bookingEmbedRoutes)
  const bookingToken = requireIngestToken('X-Booking-Token', () => config.bookingToken, 'BOOKING_TOKEN')

  // Validarea greșită răspunde 422 cu un cod stabil, fără detaliile zod (site-ul are propria validare).
  const publicErrorHandler = (error: Error & { validation?: unknown }, _req: unknown, reply: FastifyReply) => {
    // eslint-disable-next-line no-restricted-syntax -- same contract with vana-site
    if (error.validation) return reply.code(422).send({ success: false, error: 'validation' })
    throw error
  }

  server.get(
    '/api/v1/public/booking/slots',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      onRequest: bookingToken,
      schema: { querystring: SlotsQuerySchema },
      errorHandler: publicErrorHandler,
    },
    async (req) => ({ success: true, data: await service.getAvailableSlots(req.query.days) }),
  )

  server.post(
    '/api/v1/public/booking',
    {
      bodyLimit: 16 * 1024,
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      onRequest: bookingToken,
      schema: { body: PublicBookingBodySchema },
      errorHandler: publicErrorHandler,
    },
    async (req, reply) => {
      try {
        return reply.code(201).send({ success: true, data: await service.createPublicBooking(req.body) })
      } catch (err) {
        return sendBookingError(reply, err)
      }
    },
  )

  server.post(
    '/api/v1/public/booking/cancel',
    {
      bodyLimit: 1024,
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      onRequest: bookingToken,
      schema: { body: PublicCancelBodySchema },
      errorHandler: publicErrorHandler,
    },
    async (req, reply) => {
      try {
        return { success: true, data: await service.cancelByToken(req.body.token) }
      } catch (err) {
        return sendBookingError(reply, err)
      }
    },
  )

  server.get('/api/booking/settings', { preHandler: [app.authenticate] }, async () => ({
    success: true,
    data: await service.getSettings(),
  }))

  server.put('/api/booking/settings', { preHandler: [app.authenticate], schema: { body: BookingSettingsSchema } }, async (req) => ({
    success: true,
    data: await service.saveSettings(req.body),
  }))

  server.get('/api/booking/embed', { preHandler: [app.authenticate] }, async () => ({ success: true, data: await embed.getEmbedSettings() }))

  server.put('/api/booking/embed', { preHandler: [app.authenticate], schema: { body: EmbedSettingsBodySchema } }, async (req, reply) => {
    try {
      return { success: true, data: await embed.saveEmbedSettings(req.body) }
    } catch (err) {
      if (err instanceof embed.EmbedOriginError) {
        return fail(reply, 422, 'BOOKING_EMBED_ORIGIN_INVALID', { message: tr('errors.booking.embedOriginInvalid', { value: err.invalid.join(', ') }) })
      }
      throw err
    }
  })

  // Generates the token, or replaces it: the old one stops working at once.
  server.post('/api/booking/embed/token', { preHandler: [app.authenticate] }, async () => ({ success: true, data: await embed.rotateEmbedToken() }))

  server.delete('/api/booking/embed', { preHandler: [app.authenticate] }, async () => {
    await embed.revokeEmbed()
    return { success: true }
  })

  server.get('/api/booking/preview', { preHandler: [app.authenticate], schema: { querystring: SlotsQuerySchema } }, async (req) => ({
    success: true,
    data: await service.getAvailableSlots(req.query.days),
  }))

  server.get('/api/booking/blocks', { preHandler: [app.authenticate], schema: { querystring: RangeQuerySchema } }, async (req) => ({
    success: true,
    data: await service.listBlocks(req.query.from, req.query.to),
  }))

  server.post('/api/booking/blocks', { preHandler: [app.authenticate], schema: { body: BlockBodySchema } }, async (req, reply) =>
    reply.code(201).send({ success: true, data: await service.createBlock(req.body) }),
  )

  server.delete('/api/booking/blocks/:id', { preHandler: [app.authenticate], schema: { params: IdParamsSchema } }, async (req, reply) => {
    if (!(await service.deleteBlock(req.params.id))) return fail(reply, 404, 'BOOKING_BLOCK_NOT_FOUND', { message: tr('errors.booking.blockNotFound') })
    return { success: true }
  })

  server.get('/api/booking/overrides', { preHandler: [app.authenticate] }, async () => ({ success: true, data: await service.listDateOverrides() }))

  server.put('/api/booking/overrides', { preHandler: [app.authenticate], schema: { body: DateOverrideBodySchema } }, async (req) => ({
    success: true,
    data: await service.saveDateOverride(req.body),
  }))

  server.delete('/api/booking/overrides/:date', { preHandler: [app.authenticate], schema: { params: DateParamsSchema } }, async (req, reply) => {
    if (!(await service.deleteDateOverride(req.params.date))) return fail(reply, 404, 'BOOKING_OVERRIDE_NOT_FOUND', { message: tr('errors.booking.overrideNotFound') })
    return { success: true }
  })

  server.get('/api/booking/bookings', { preHandler: [app.authenticate], schema: { querystring: RangeQuerySchema } }, async (req) => ({
    success: true,
    data: await service.listBookings(req.query.from, req.query.to),
  }))

  server.post(
    '/api/booking/bookings/:id/cancel',
    { preHandler: [app.authenticate], schema: { params: IdParamsSchema, body: z.object({ notifyVisitor: z.boolean().default(true) }).prefault({}) } },
    async (req, reply) => {
      if (!(await service.cancelById(req.params.id, req.body.notifyVisitor))) {
        return fail(reply, 404, 'BOOKING_NOT_FOUND', { message: tr('errors.booking.notFoundOrCancelled') })
      }
      return { success: true }
    },
  )
}
