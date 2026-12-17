import { describe, expect, it } from 'vitest'
import type { PlainRecord } from './crypto/engine'
import { fragmentAround, groupByConversation, SEARCH_LIMIT, searchPlain } from './search'

function record(messageId: string, body: string, overrides: Partial<PlainRecord> = {}): PlainRecord {
  return {
    messageId,
    conversationId: 'c1',
    authorUserId: 'u1',
    createdAt: `2026-12-01T10:00:${messageId.padStart(2, '0')}.000Z`,
    body,
    attachments: [],
    ...overrides,
  }
}

describe('searchPlain', () => {
  it('ignores case and diacritics on both sides', () => {
    const records = [record('1', 'Ședința de mâine e la ora 10'), record('2', 'altceva')]
    expect(searchPlain(records, 'SEDINTA').map((hit) => hit.messageId)).toEqual(['1'])
    expect(searchPlain(records, 'mâine').map((hit) => hit.messageId)).toEqual(['1'])
  })

  it('needs two characters and finds nothing in an empty body', () => {
    expect(searchPlain([record('1', 'abc')], 'a')).toEqual([])
    expect(searchPlain([record('1', '')], 'ab')).toEqual([])
  })

  it('returns the newest first and stops at the limit', () => {
    const records = Array.from({ length: SEARCH_LIMIT + 50 }, (_, i) =>
      record(String(i), 'factura', { createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString() }),
    )
    const hits = searchPlain(records, 'factura')
    expect(hits).toHaveLength(SEARCH_LIMIT)
    expect(hits[0]!.messageId).toBe(String(SEARCH_LIMIT + 49))
  })

  it('counts an edited message once, with the newest text', () => {
    const edited = [record('1', 'factura nouă', { editedAt: '2026-12-02T10:00:00.000Z' }), record('1', 'factura veche')]
    for (const records of [edited, [...edited].reverse()]) {
      const hits = searchPlain(records, 'factura')
      expect(hits).toHaveLength(1)
      expect(hits[0]!.body).toBe('factura nouă')
      expect(searchPlain(records, 'veche')).toEqual([])
    }
  })

  it('has nothing for a deleted message, whose records the engine drops', async () => {
    const { memoryCryptoStore } = await import('./crypto/store')
    const store = memoryCryptoStore()
    await store.put('plain', '7:abc', record('7', 'factura ștearsă'))
    await store.put('plain', '7:def', record('7', 'factura ștearsă acum', { editedAt: '2026-12-02T10:00:00.000Z' }))
    await store.put('plain', '8:abc', record('8', 'factura rămâne'))
    const { E2EEngine } = await import('./crypto/engine')
    const engine = Object.create(E2EEngine.prototype) as InstanceType<typeof E2EEngine>
    Object.assign(engine, { store })
    await engine.forgetMessage('7')
    expect(searchPlain(await engine.decryptedAll(), 'factura').map((hit) => hit.messageId)).toEqual(['8'])
  })
})

describe('groupByConversation', () => {
  it('groups hits and puts the conversation with the newest hit first', () => {
    const hits = searchPlain(
      [
        record('1', 'plata', { conversationId: 'a' }),
        record('3', 'plata', { conversationId: 'b' }),
        record('2', 'plata', { conversationId: 'a' }),
      ],
      'plata',
    )
    const groups = groupByConversation(hits)
    expect(groups.map((g) => g.conversationId)).toEqual(['b', 'a'])
    expect(groups[1]!.hits.map((h) => h.messageId)).toEqual(['2', '1'])
  })
})

describe('fragmentAround', () => {
  it('keeps a short body whole and cuts a long one around the match', () => {
    expect(fragmentAround('scurt cu plata', 'plata')).toBe('scurt cu plata')
    const long = `${'x '.repeat(100)}plata${' y'.repeat(100)}`
    const fragment = fragmentAround(long, 'plata', 10)
    expect(fragment.startsWith('…')).toBe(true)
    expect(fragment.endsWith('…')).toBe(true)
    expect(fragment).toContain('plata')
    expect(fragment.length).toBeLessThan(40)
  })
})
