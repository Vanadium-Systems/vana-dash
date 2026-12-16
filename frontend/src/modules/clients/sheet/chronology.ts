import { formatMoney } from '@/shared/lib/format'
import { t } from '@/shared/lib/i18n'
import type { TimelineRow } from './types'

export type ChronologySource = 'email' | 'call' | 'note' | 'task' | 'invoice' | 'contract'

export interface ChronologyEntry {
  key: string
  source: ChronologySource
  title: string
  at: string
  /** Where the object opens; absent when it lives on this very sheet. */
  href: string | null
}

export interface ChronologyInvoice {
  id: string
  documentNumber: string | null
  amount: string
  currency: string
  issuedAt: string | null
  createdAt: string
}

export interface ChronologyContract {
  id: string
  title: string
  number: string | null
  signedOn: string | null
  startsOn: string | null
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

function fromTimeline(row: TimelineRow): ChronologyEntry | null {
  const data = row.data
  const base = { key: `${row.kind}-${row.id}`, at: row.at, href: null }
  switch (row.kind) {
    case 'email':
      return { ...base, source: 'email', title: t(data.kind === 'received' ? 'clients:sheet.activity.emailIn' : 'clients:sheet.activity.emailOut', { subject: text(data.subject) }) }
    case 'call':
      return { ...base, source: 'call', title: t('clients:sheet.activity.call', { title: text(data.title) }), href: `/calls/${row.id}` }
    case 'note':
      return { ...base, source: 'note', title: text(data.body) }
    case 'task':
      return { ...base, source: 'task', title: text(data.title) }
    default:
      return null
  }
}

/** One list, newest first, from the sheet's own stream plus the invoices and contracts the person may read. */
export function buildChronology(parts: { timeline: TimelineRow[]; invoices: ChronologyInvoice[]; contracts: ChronologyContract[] }): ChronologyEntry[] {
  const entries: ChronologyEntry[] = [
    ...parts.timeline.flatMap((row) => fromTimeline(row) ?? []),
    ...parts.invoices.map((invoice): ChronologyEntry => ({
      key: `invoice-${invoice.id}`,
      source: 'invoice',
      title: t('clients:sheet.chronology.invoice', { number: invoice.documentNumber ?? t('clients:sheet.chronology.draft'), amount: formatMoney(invoice.amount, invoice.currency) }),
      at: invoice.issuedAt ?? invoice.createdAt,
      href: `/accounting/records/${invoice.id}`,
    })),
    ...parts.contracts.flatMap((contract): ChronologyEntry[] => {
      const at = contract.signedOn ?? contract.startsOn
      if (!at) return []
      return [{ key: `contract-${contract.id}`, source: 'contract', title: t('clients:sheet.chronology.contract', { title: contract.title }), at, href: `/clients/contracte/${contract.id}` }]
    }),
  ]
  return entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}
