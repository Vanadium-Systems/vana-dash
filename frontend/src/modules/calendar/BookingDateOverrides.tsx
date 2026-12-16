import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/shared/components/ui/button'
import { Checkbox } from '@/shared/components/ui/checkbox'
import { Input } from '@/shared/components/ui/input'
import { TimeInput } from '@/shared/components/ui/time-input'
import { api } from '@/shared/lib/api'
import { intlTag } from '@/shared/lib/format'
import { t } from '@/shared/lib/i18n'
import type { BookingDateOverride } from '@/shared/lib/types'

// Days that replace the weekly schedule: closed, or with their own hours. The slot list (and the
// public embed) follow them; deleting a row puts the day back on the weekly schedule.

const overridesKey = ['booking', 'overrides'] as const
const previewKey = ['booking', 'preview'] as const

// 'YYYY-MM-DD' is a calendar day, not an instant: format it in UTC so no zone shifts it.
const dayLabel = (date: string) =>
  new Intl.DateTimeFormat(intlTag(), { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))

export function BookingDateOverrides() {
  const queryClient = useQueryClient()
  const overrides = useQuery({ queryKey: overridesKey, queryFn: () => api.get<BookingDateOverride[]>('/api/booking/overrides') })
  const [date, setDate] = useState('')
  const [closed, setClosed] = useState(true)
  const [from, setFrom] = useState('10:00')
  const [to, setTo] = useState('14:00')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: overridesKey })
    void queryClient.invalidateQueries({ queryKey: previewKey })
  }

  const save = useMutation({
    mutationFn: (body: { date: string; isClosed: boolean; intervals: Array<{ start: string; end: string }>; reason?: string }) => api.put<BookingDateOverride>('/api/booking/overrides', body),
    onSuccess: () => {
      refresh()
      setReason('')
      toast.success(t('calendar:booking.overrides.saved'))
    },
    onError: () => setError(t('calendar:booking.overrides.saveFailed')),
  })
  const remove = useMutation({
    mutationFn: (day: string) => api.delete<void>(`/api/booking/overrides/${day}`),
    onSuccess: refresh,
    onError: () => toast.error(t('calendar:booking.overrides.deleteFailed')),
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!date) {
      setError(t('calendar:booking.overrides.pickDay'))
      return
    }
    if (!closed && from >= to) {
      setError(t('calendar:booking.endAfterStart'))
      return
    }
    setError(null)
    save.mutate({ date, isClosed: closed, intervals: closed ? [] : [{ start: from, end: to }], reason: reason.trim() || undefined })
  }

  const rows = overrides.data ?? []
  return (
    <section className="space-y-2">
      <h3 className="text-xs text-muted-foreground">{t('calendar:booking.overrides.title')}</h3>
      {rows.length === 0 ? <p className="text-muted-foreground">{t('calendar:booking.overrides.none')}</p> : null}
      <ul className="space-y-1">
        {rows.map((o) => (
          <li key={o.date} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate">
              <span className="text-xs tnum">{dayLabel(o.date)}</span>
              <span className="text-muted-foreground">
                {' · '}
                {o.isClosed ? t('calendar:booking.overrides.closed') : o.intervals.map((i) => `${i.start}-${i.end}`).join(', ')}
                {o.reason ? ` · ${o.reason}` : ''}
              </span>
            </span>
            <Button variant="ghost" size="icon-sm" title={t('calendar:booking.overrides.remove')} disabled={remove.isPending} onClick={() => remove.mutate(o.date)}>
              <Trash2 />
              <span className="sr-only">{t('calendar:booking.overrides.remove')}</span>
            </Button>
          </li>
        ))}
      </ul>
      <form onSubmit={submit} className="space-y-2 pt-1">
        <Input type="date" aria-label={t('calendar:booking.day')} value={date} onChange={(e) => setDate(e.target.value)} />
        <label className="flex items-center gap-2">
          <Checkbox checked={closed} onChange={(e) => setClosed(e.target.checked)} />
          {t('calendar:booking.overrides.dayClosed')}
        </label>
        {closed ? null : (
          <div className="grid grid-cols-2 gap-2">
            <TimeInput aria-label={t('common:labels.from')} className="min-w-0" value={from} onChange={setFrom} />
            <TimeInput aria-label={t('common:labels.until')} className="min-w-0" value={to} onChange={setTo} />
          </div>
        )}
        <div className="flex gap-2">
          <Input aria-label={t('calendar:booking.reasonOptional')} placeholder={t('calendar:booking.reasonOptional')} value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button type="submit" variant="outline" disabled={save.isPending}>
            {t('calendar:booking.overrides.add')}
          </Button>
        </div>
        {error ? <p className="text-xs text-destructive-text">{error}</p> : null}
      </form>
    </section>
  )
}
