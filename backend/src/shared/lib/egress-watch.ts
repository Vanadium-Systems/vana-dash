import dns from 'node:dns'
import { isIP } from 'node:net'
import { promisify } from 'node:util'

// Observation, not blocking: every hostname the backend resolves goes into an in-memory set, and
// jobs/egress-watch.ts raises an alert for the ones that are neither in KNOWN_SUFFIXES nor in the
// company settings. The list mirrors docs-internal/E15_IESIRI.md. This module is the first import
// of index.ts and must stay free of imports that open connections.

// Each entry matches the domain itself and any subdomain of it.
export const KNOWN_SUFFIXES = [
  // Romanian public sources and accounting
  'anaf.ro', 'bnr.ro', 'e-licitatie.ro',
  // email, banking, analytics
  'resend.com', 'revolut.com', 'posthog.com',
  // investments and news
  'coingecko.com', 'geckoterminal.com', 'finnhub.io', 'twelvedata.com', 'binance.com', 'binance.vision',
  'trading212.com', 'reuters.com', 'cnbc.com',
  // assistant AI
  'openrouter.ai', 'anthropic.com',
  // push: FCM / Firebase, then the browser push services (Chrome, Firefox, Safari, Edge)
  'googleapis.com', 'google.com', 'gstatic.com', 'firebaseio.com', 'mozilla.com', 'push.apple.com', 'notify.windows.com',
  // object storage (Archive, voice notes, backups)
  'r2.cloudflarestorage.com',
  // deploy images and OS updates
  'ghcr.io', 'githubusercontent.com', 'github.com', 'debian.org',
]

// Not worth an alert: docker service names have no dot, the rest never leaves the machine or the tailnet.
const IGNORED_SUFFIXES = ['localhost', 'internal', 'local', 'ts.net']

// shortcut: the set stops growing here so a flood of random names cannot eat memory; the job
// reads it every 10 minutes, so this is far above what a real backend resolves.
const MAX_SEEN = 5000

const seen = new Set<string>()

export function normalizeHost(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/\.$/, '')
}

export function matchesSuffix(hostname: string, suffixes: readonly string[]): boolean {
  const host = normalizeHost(hostname)
  return suffixes.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))
}

export function isIgnoredHost(hostname: string): boolean {
  const host = normalizeHost(hostname)
  if (!host.includes('.') || isIP(host.replace(/^\[|\]$/g, '')) !== 0) return true
  return matchesSuffix(host, IGNORED_SUFFIXES)
}

export function recordHost(hostname: unknown): void {
  if (typeof hostname !== 'string' || hostname === '') return
  const host = normalizeHost(hostname)
  if (isIgnoredHost(host) || seen.size >= MAX_SEEN) return
  seen.add(host)
}

export function getSeenHosts(): Set<string> {
  return seen
}

// dns.lookup has several overloads; a structural type that accepts all of them needs any.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LookupFn = (...args: any[]) => any

/** Wraps lookup (callback) and promises.lookup on `target`; arguments, results and errors pass through untouched. */
export function installEgressWatch(target: { lookup: LookupFn; promises: { lookup: LookupFn } } = dns): void {
  const originalLookup = target.lookup
  const wrappedLookup: LookupFn = function (this: unknown, hostname: unknown, ...rest: unknown[]) {
    recordHost(hostname)
    return originalLookup.call(this, hostname, ...rest)
  }
  // util.promisify(dns.lookup) resolves to { address, family } through this symbol.
  const custom = (originalLookup as unknown as Record<symbol, unknown>)[promisify.custom]
  if (custom) Object.defineProperty(wrappedLookup, promisify.custom, { value: custom, configurable: true })
  target.lookup = wrappedLookup as typeof target.lookup

  const originalPromisesLookup = target.promises.lookup
  target.promises.lookup = function (this: unknown, hostname: unknown, ...rest: unknown[]) {
    recordHost(hostname)
    return originalPromisesLookup.call(this, hostname, ...rest)
  } as typeof target.promises.lookup
}

if (!process.env.VITEST && process.env.NODE_ENV !== 'test') installEgressWatch()
