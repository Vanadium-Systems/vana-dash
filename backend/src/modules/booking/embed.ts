import { randomBytes } from 'node:crypto'

// Public embed of the booking picker: which sites may frame it, and the token that names the company.

export const EMBED_TOKEN_PREFIX = 'pk_book_'

export function generateEmbedToken(): string {
  return EMBED_TOKEN_PREFIX + randomBytes(16).toString('hex')
}

export function isEmbedToken(value: string): boolean {
  return /^pk_book_[0-9a-f]{32}$/.test(value)
}

/**
 * "https://client.ro" or "https://client.ro:8443": scheme + host (+ port), nothing else. A path,
 * a wildcard or a non-https scheme is refused; http only for localhost, for testing a site locally.
 * Returns the canonical origin (lowercase, no trailing slash) or null.
 */
export function normalizeOrigin(raw: string): string | null {
  const value = raw.trim()
  if (!value || /[\s*;,'"]/.test(value)) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  const localhost = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && localhost)) return null
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return null
  return url.origin
}

/** Every entry must be a valid origin; returns the deduplicated list, or the entries that failed. */
export function parseAllowedOrigins(entries: readonly string[]): { ok: true; origins: string[] } | { ok: false; invalid: string[] } {
  const origins = new Set<string>()
  const invalid: string[] = []
  for (const entry of entries) {
    const origin = normalizeOrigin(entry)
    if (origin) origins.add(origin)
    else invalid.push(entry)
  }
  return invalid.length > 0 ? { ok: false, invalid } : { ok: true, origins: [...origins] }
}

/** The CSP of the embed page. No allowed origin = nobody may frame it. */
export function embedContentSecurityPolicy(allowedOrigins: readonly string[]): string {
  const ancestors = allowedOrigins.length > 0 ? allowedOrigins.join(' ') : "'none'"
  return [
    "default-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
    "script-src 'self'",
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    `frame-ancestors ${ancestors}`,
  ].join(';')
}
