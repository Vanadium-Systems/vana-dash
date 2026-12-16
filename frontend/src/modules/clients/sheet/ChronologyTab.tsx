import { useQuery } from '@tanstack/react-query'
import { FileText, ListChecks, Mail, Phone, Plus, Receipt, StickyNote, type LucideIcon } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '@/shared/components/ui/button'
import { ListSkeleton } from '@/shared/components/ui/skeleton'
import { useMe } from '@/shared/hooks/use-me'
import { api } from '@/shared/lib/api'
import { formatDateTime } from '@/shared/lib/format'
import { t } from '@/shared/lib/i18n'
import { buildChronology, type ChronologyContract, type ChronologyInvoice, type ChronologySource } from './chronology'
import type { ProspectSheet } from './types'
import { useTimeline } from './use-sheet'

const ICON: Record<ChronologySource, LucideIcon> = { email: Mail, call: Phone, note: StickyNote, task: ListChecks, invoice: Receipt, contract: FileText }

/** Everything about this client in one list. A source is requested only when the person holds its feature, so a colleague without invoicing makes no invoice request. */
export function ChronologyTab({ sheet, onWrite, onTask }: { sheet: ProspectSheet; onWrite: (() => void) | null; onTask: () => void }) {
  const { can } = useMe()
  const navigate = useNavigate()
  const timeline = useTimeline(sheet.id)
  const seesInvoices = can('facturi.view') && Boolean(sheet.billingClientId)
  const invoices = useQuery({
    queryKey: ['invoicing', 'invoices', 'client', sheet.billingClientId],
    queryFn: () => api.get<ChronologyInvoice[]>(`/api/invoicing/invoices?billingClientId=${sheet.billingClientId}`),
    enabled: seesInvoices,
  })
  const seesContracts = can('facturi.contracte')
  const contractQuery = new URLSearchParams({ prospectId: sheet.id, pageSize: '50', ...(sheet.billingClientId ? { billingClientId: sheet.billingClientId } : {}) })
  const contracts = useQuery({
    queryKey: ['contracts', 'registry', 'client', sheet.id, sheet.billingClientId],
    queryFn: () => api.get<{ items: ChronologyContract[] }>(`/api/contracts/registry?${contractQuery}`),
    enabled: seesContracts,
  })

  const entries = buildChronology({
    timeline: timeline.data?.pages.flatMap((page) => page.entries) ?? [],
    invoices: seesInvoices ? (invoices.data ?? []) : [],
    contracts: seesContracts ? (contracts.data?.items ?? []) : [],
  })
  const loading = timeline.isPending || (seesInvoices && invoices.isPending) || (seesContracts && contracts.isPending)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {onWrite ? (
          <Button type="button" variant="outline" size="sm" onClick={onWrite}>
            <Plus className="h-4 w-4" /> {t('clients:sheet.chronology.addEmail')}
          </Button>
        ) : null}
        {can('facturi.emitere') && sheet.billingClientId ? (
          <Button type="button" variant="outline" size="sm" onClick={() => navigate(`/accounting/invoices/new?client=${sheet.billingClientId}`)}>
            <Plus className="h-4 w-4" /> {t('clients:sheet.chronology.addInvoice')}
          </Button>
        ) : null}
        {sheet.canEdit ? (
          <Button type="button" variant="outline" size="sm" onClick={onTask}>
            <Plus className="h-4 w-4" /> {t('clients:sheet.chronology.addTask')}
          </Button>
        ) : null}
      </div>
      {loading ? (
        <ListSkeleton rows={5} />
      ) : entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('clients:sheet.chronology.empty')}</p>
      ) : (
        <ul className="divide-y text-sm">
          {entries.map((entry) => {
            const Icon = ICON[entry.source]
            return (
              <li key={entry.key} className="flex items-start gap-3 py-2.5">
                <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  {entry.href ? (
                    <Link to={entry.href} className="line-clamp-2 underline-offset-2 hover:underline">
                      {entry.title}
                    </Link>
                  ) : (
                    <span className="line-clamp-2 whitespace-pre-wrap">{entry.title}</span>
                  )}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatDateTime(entry.at)}</span>
              </li>
            )
          })}
        </ul>
      )}
      {timeline.hasNextPage ? (
        <Button type="button" variant="outline" disabled={timeline.isFetchingNextPage} onClick={() => void timeline.fetchNextPage()}>
          {t('clients:sheet.activity.more')}
        </Button>
      ) : null}
    </div>
  )
}
