import { describe, expect, it } from 'vitest'
import { buildChronology } from './chronology'

describe('buildChronology', () => {
  it('merges the sources newest first and drops what is not a chronology item', () => {
    const entries = buildChronology({
      timeline: [
        { id: 'n1', kind: 'note', at: '2026-12-10T10:00:00Z', author: null, data: { body: 'Called back' } },
        { id: 'a1', kind: 'audit', at: '2026-12-16T10:00:00Z', author: null, data: {} },
        { id: 'e1', kind: 'email', at: '2026-12-01T10:00:00Z', author: null, data: { kind: 'sent', subject: 'Offer' } },
      ],
      invoices: [{ id: 'i1', documentNumber: 'F-12', amount: '119.00', currency: 'RON', issuedAt: '2026-12-12T00:00:00Z', createdAt: '2026-12-11T00:00:00Z' }],
      contracts: [
        { id: 'c1', title: 'Service', number: null, signedOn: '2026-12-05', startsOn: null },
        { id: 'c2', title: 'Undated', number: null, signedOn: null, startsOn: null },
      ],
    })
    expect(entries.map((entry) => entry.key)).toEqual(['invoice-i1', 'note-n1', 'contract-c1', 'email-e1'])
    expect(entries[0]).toMatchObject({ source: 'invoice', href: '/accounting/records/i1' })
    expect(entries[2]).toMatchObject({ source: 'contract', href: '/clients/contracte/c1' })
  })

  it('dates an unissued invoice by its creation', () => {
    const [entry] = buildChronology({
      timeline: [],
      invoices: [{ id: 'i2', documentNumber: null, amount: '10', currency: 'RON', issuedAt: null, createdAt: '2026-12-02T00:00:00Z' }],
      contracts: [],
    })
    expect(entry?.at).toBe('2026-12-02T00:00:00Z')
  })
})
