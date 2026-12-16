import { eq } from 'drizzle-orm'
import { db } from '../../shared/db/client.js'
import { bookingEmbeds } from '../../shared/db/schema/index.js'
import { withRlsBypass } from '../../shared/lib/tenancy.js'
import { generateEmbedToken, parseAllowedOrigins } from './embed.js'

export interface EmbedSettings {
  enabled: boolean
  publicToken: string | null
  allowedOrigins: string[]
}

export class EmbedOriginError extends Error {
  constructor(readonly invalid: string[]) {
    super('invalid_origin')
  }
}

const toSettings = (row: typeof bookingEmbeds.$inferSelect): EmbedSettings => ({
  enabled: row.enabled,
  publicToken: row.publicToken,
  allowedOrigins: row.allowedOrigins,
})

export async function getEmbedSettings(): Promise<EmbedSettings> {
  const [row] = await db.select().from(bookingEmbeds)
  return row ? toSettings(row) : { enabled: false, publicToken: null, allowedOrigins: [] }
}

/** Saves the switch and the allowlist; the first save also creates the token. */
export async function saveEmbedSettings(input: { enabled: boolean; allowedOrigins: string[] }): Promise<EmbedSettings> {
  const parsed = parseAllowedOrigins(input.allowedOrigins.filter((entry) => entry.trim() !== ''))
  if (!parsed.ok) throw new EmbedOriginError(parsed.invalid)
  const [row] = await db
    .insert(bookingEmbeds)
    .values({ publicToken: generateEmbedToken(), enabled: input.enabled, allowedOrigins: parsed.origins })
    .onConflictDoUpdate({ target: bookingEmbeds.tenantId, set: { enabled: input.enabled, allowedOrigins: parsed.origins, updatedAt: new Date() } })
    .returning()
  return toSettings(row!)
}

/** A new token replaces the old one at once: every page still using the old one stops working. */
export async function rotateEmbedToken(): Promise<EmbedSettings> {
  const [row] = await db
    .insert(bookingEmbeds)
    .values({ publicToken: generateEmbedToken() })
    .onConflictDoUpdate({ target: bookingEmbeds.tenantId, set: { publicToken: generateEmbedToken(), updatedAt: new Date() } })
    .returning()
  return toSettings(row!)
}

export async function revokeEmbed(): Promise<void> {
  // One row per company; RLS limits the delete to the caller's.
  await db.delete(bookingEmbeds)
}

/**
 * The embed page has no session: the token says which company it belongs to. The lookup has to
 * cross companies (RLS would hide every row without a tenant), and it returns only the tenant id
 * and the allowlist of an enabled embed.
 */
export async function resolveEmbed(token: string): Promise<{ tenantId: string; allowedOrigins: string[] } | null> {
  const [row] = await withRlsBypass(() => db.select().from(bookingEmbeds).where(eq(bookingEmbeds.publicToken, token)))
  return row?.enabled ? { tenantId: row.tenantId, allowedOrigins: row.allowedOrigins } : null
}
