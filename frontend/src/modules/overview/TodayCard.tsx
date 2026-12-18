import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BellRing, Bot, CalendarCheck, CalendarClock, CircleCheck, FileText, Mail, Receipt } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CompleteTaskDialog, type CompletableTask } from '@/modules/clients/tasks/CompleteTaskDialog'
import { Skeleton } from '@/shared/components/ui/skeleton'
import { api } from '@/shared/lib/api'
import { formatListDate } from '@/shared/lib/format'
import { t } from '@/shared/lib/i18n'

// Mirrors `TodayItem` from backend `modules/auth/today.ts`.
type TodayKind = 'invoice_due' | 'task' | 'event' | 'email_unanswered' | 'booking' | 'alert' | 'contract_to_sign' | 'agent_proposal'

interface TodayItem {
  kind: TodayKind
  id: string
  title: string
  at: string | null
  to: string
  taskKind?: string
  prospectId?: string
  prospectName?: string
}

const KIND_ICON: Record<TodayKind, LucideIcon> = {
  invoice_due: Receipt,
  task: CircleCheck,
  event: CalendarClock,
  email_unanswered: Mail,
  booking: CalendarCheck,
  alert: BellRing,
  contract_to_sign: FileText,
  agent_proposal: Bot,
}

/** "Ce am de făcut azi": one list over tasks, events, alerts, due invoices and contracts, in time order. */
export function TodayCard() {
  const queryClient = useQueryClient()
  const [completing, setCompleting] = useState<CompletableTask | null>(null)
  const today = useQuery({
    queryKey: ['me', 'today'],
    queryFn: () => api.get<{ items: TodayItem[] }>('/api/me/today'),
    staleTime: 60_000,
  })
  const items = today.data?.items ?? []

  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-4" aria-label={t('overview:dayList.title')}>
      <h2 className="text-base font-semibold">{t('overview:dayList.title')}</h2>
      {today.isPending ? (
        <div className="space-y-2" aria-hidden="true">
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-8 w-full" />
          ))}
        </div>
      ) : today.isError ? (
        <p className="text-sm text-muted-foreground">
          {t('overview:dayList.loadFailed')}{' '}
          <button type="button" className="underline" onClick={() => void today.refetch()}>
            {t('common:actions.retry')}
          </button>
        </p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('overview:dayList.empty')}</p>
      ) : (
        <ul className="gap-x-10 lg:columns-2">
          {items.map((item) => {
            const Icon = KIND_ICON[item.kind]
            const completable = item.kind === 'task' && item.prospectId && item.prospectName && item.taskKind
            return (
              <li key={`${item.kind}:${item.id}`} className="flex break-inside-avoid items-center gap-2.5 border-b last:border-b-0">
                {completable ? (
                  // native: round check, like a task list
                  <button
                    type="button"
                    className="flex h-control-md w-6 shrink-0 items-center justify-center"
                    aria-label={t('overview:dayList.complete', { title: item.title })}
                    onClick={() => setCompleting({ id: item.id, kind: item.taskKind!, title: item.title, prospectId: item.prospectId!, prospectName: item.prospectName! })}
                  >
                    <span className="h-4 w-4 rounded-full border border-muted-foreground" />
                  </button>
                ) : null}
                <Link to={item.to} className="flex h-control-md min-w-0 flex-1 items-center gap-2.5 text-sm hover:text-foreground">
                  <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-label={t(`overview:dayList.kind.${item.kind}`)} role="img" />
                  <span className="min-w-0 flex-1 truncate">{item.title}</span>
                  {item.at ? <span className="shrink-0 text-xs text-muted-foreground">{formatListDate(item.at)}</span> : null}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      <CompleteTaskDialog
        task={completing}
        onOpenChange={(open) => {
          if (open) return
          setCompleting(null)
          void queryClient.invalidateQueries({ queryKey: ['me', 'today'] })
        }}
      />
    </section>
  )
}
