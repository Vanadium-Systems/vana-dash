import { describe, expect, it } from 'vitest'
import { normalizeLiveKitWsUrl, toLiveKitHttpUrl } from './livekit.js'
import { htmlToPlainText } from '../../modules/email/html-to-text.js'
import { isValidSenderPattern } from '../../modules/accounting/schema.js'

describe('CodeQL security hardening helpers', () => {
  it('strips trailing slashes linearly in LiveKit URL helpers', () => {
    expect(toLiveKitHttpUrl('  wss://live.example.com///  ')).toBe('https://live.example.com')
    expect(normalizeLiveKitWsUrl('https://live.example.com////')).toBe('wss://live.example.com')
    const manySlashes = `wss://live.example.com${'/'.repeat(20_000)}`
    expect(toLiveKitHttpUrl(manySlashes)).toBe('https://live.example.com')
  })

  it('strips reassembled comments, scripts, and tags in htmlToPlainText without ReDoS', () => {
    expect(htmlToPlainText('Hello <!<!---->-- hidden --> world')).toBe('Hello world')
    expect(htmlToPlainText('Hello <!-- unclosed comment')).toBe('Hello')
    expect(htmlToPlainText('A <scr<script>x</script>ipt>alert(1)</script> B')).toBe('A B')
    expect(htmlToPlainText(`ok ${'<!--'.repeat(5_000)}`)).toBe('ok')
  })

  it('validates sender patterns linearly without ReDoS', () => {
    expect(isValidSenderPattern('billing@acme.example.com')).toBe(true)
    expect(isValidSenderPattern('@acme.example.com')).toBe(true)
    expect(isValidSenderPattern('not-an-email')).toBe(false)
    expect(isValidSenderPattern(`!@!.${'!.'.repeat(5_000)}`)).toBe(false)
  })
})
