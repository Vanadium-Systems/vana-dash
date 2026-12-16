import { describe, expect, it } from 'vitest'
import { embedContentSecurityPolicy, generateEmbedToken, isEmbedToken, normalizeOrigin, parseAllowedOrigins } from './embed.js'

describe('normalizeOrigin', () => {
  it('accepts scheme + host (+ port) and canonicalizes', () => {
    expect(normalizeOrigin('https://client.ro')).toBe('https://client.ro')
    expect(normalizeOrigin('https://Client.RO/')).toBe('https://client.ro')
    expect(normalizeOrigin('https://www.client.ro:8443')).toBe('https://www.client.ro:8443')
    expect(normalizeOrigin('http://localhost:5173')).toBe('http://localhost:5173')
  })

  it.each([
    'http://client.ro',
    'https://*.client.ro',
    'https://client.ro/page',
    'https://client.ro?x=1',
    'https://user:pw@client.ro',
    'client.ro',
    '',
    "https://client.ro; script-src *",
    'https://client.ro https://evil.example',
    'javascript:alert(1)',
    '*',
  ])('refuses %j', (value) => {
    expect(normalizeOrigin(value)).toBeNull()
  })
})

describe('parseAllowedOrigins', () => {
  it('deduplicates valid entries', () => {
    expect(parseAllowedOrigins(['https://client.ro', 'https://client.ro/'])).toEqual({ ok: true, origins: ['https://client.ro'] })
  })

  it('lists every invalid entry', () => {
    expect(parseAllowedOrigins(['https://client.ro', 'http://client.ro', '*'])).toEqual({ ok: false, invalid: ['http://client.ro', '*'] })
  })
})

describe('embedContentSecurityPolicy', () => {
  it('sets frame-ancestors to the allowlist', () => {
    const csp = embedContentSecurityPolicy(['https://client.ro', 'https://www.client.ro'])
    expect(csp).toContain('frame-ancestors https://client.ro https://www.client.ro')
    expect(csp).toContain("script-src 'self'")
  })

  it('forbids framing when the list is empty', () => {
    expect(embedContentSecurityPolicy([])).toContain("frame-ancestors 'none'")
  })
})

describe('embed token', () => {
  it('is pk_book_ + 32 hex and unique', () => {
    const token = generateEmbedToken()
    expect(isEmbedToken(token)).toBe(true)
    expect(token).not.toBe(generateEmbedToken())
    expect(isEmbedToken('pk_book_xyz')).toBe(false)
  })
})
