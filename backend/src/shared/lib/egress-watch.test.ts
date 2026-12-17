import { describe, expect, it } from 'vitest'
import { getSeenHosts, installEgressWatch, isIgnoredHost, matchesSuffix, recordHost } from './egress-watch.js'

describe('matchesSuffix', () => {
  it('matches the exact domain and its subdomains, not a look-alike', () => {
    expect(matchesSuffix('anaf.ro', ['anaf.ro'])).toBe(true)
    expect(matchesSuffix('api.anaf.ro', ['anaf.ro'])).toBe(true)
    expect(matchesSuffix('API.ANAF.RO.', ['anaf.ro'])).toBe(true)
    expect(matchesSuffix('evilanaf.ro', ['anaf.ro'])).toBe(false)
    expect(matchesSuffix('anaf.ro.evil.com', ['anaf.ro'])).toBe(false)
  })
})

describe('isIgnoredHost', () => {
  it('ignores IP literals, names without a dot and local suffixes', () => {
    for (const host of ['10.0.0.5', '::1', '[2001:db8::1]', 'localhost', 'postgres', 'host.docker.internal', 'nas.local', 'box.tail1234.ts.net']) {
      expect(isIgnoredHost(host)).toBe(true)
    }
    expect(isIgnoredHost('example.com')).toBe(false)
  })

  it('recordHost keeps only real domains', () => {
    getSeenHosts().clear()
    for (const host of ['Evil.Example.COM.', '1.2.3.4', 'caddy', undefined, '']) recordHost(host)
    expect([...getSeenHosts()]).toEqual(['evil.example.com'])
    getSeenHosts().clear()
  })
})

describe('installEgressWatch', () => {
  it('records the hostname and returns the same result and the same error', async () => {
    getSeenHosts().clear()
    const fake = {
      lookup: (hostname: string, options: unknown, cb: (err: Error | null, address?: string) => void) =>
        hostname === 'broken.example.com' ? cb(new Error('ENOTFOUND')) : cb(null, '192.0.2.1'),
      promises: {
        lookup: async (hostname: string) => {
          if (hostname === 'broken.example.com') throw new Error('ENOTFOUND')
          return { address: '192.0.2.1', family: 4 }
        },
      },
    }
    installEgressWatch(fake)

    const viaCallback = await new Promise((resolve) => fake.lookup('ok.example.com', {}, (err, address) => resolve({ err, address })))
    expect(viaCallback).toEqual({ err: null, address: '192.0.2.1' })
    expect(await fake.promises.lookup('ok2.example.com')).toEqual({ address: '192.0.2.1', family: 4 })
    await expect(fake.promises.lookup('broken.example.com')).rejects.toThrow('ENOTFOUND')
    const viaCallbackError = await new Promise<Error | null>((resolve) => fake.lookup('broken.example.com', {}, (err) => resolve(err)))
    expect(viaCallbackError?.message).toBe('ENOTFOUND')

    expect([...getSeenHosts()].sort()).toEqual(['broken.example.com', 'ok.example.com', 'ok2.example.com'])
    getSeenHosts().clear()
  })
})
