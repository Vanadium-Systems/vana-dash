import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { companyDay, zonedInstant } from '@/modules/clients/sheet/schedule-time'
import { Button } from '@/shared/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog'
import { Field } from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import { Select } from '@/shared/components/ui/select'
import { Textarea } from '@/shared/components/ui/textarea'
import { TimeInput } from '@/shared/components/ui/time-input'
import { api } from '@/shared/lib/api'
import { toastError } from '@/shared/lib/errors'
import { companyTimeZone } from '@/shared/lib/format'
import { t, type TKey } from '@/shared/lib/i18n'
import type { ThreadRow } from './MessageBubble'

type Priority = 'low' | 'medium' | 'high'
const PRIORITIES: readonly Priority[] = ['low', 'medium', 'high']
const PRIORITY_LABEL: Record<Priority, TKey> = {
  low: 'clients:sheet.schedule.priorities.low',
  medium: 'clients:sheet.schedule.priorities.medium',
  high: 'clients:sheet.schedule.priorities.high',
}

interface ProspectOption {
  id: string
  name: string
}

function defaultTitle(body: string): string {
  const firstLine = body.trim().split(/\r?\n/)[0] ?? ''
  return firstLine.length > 120 ? `${firstLine.slice(0, 117)}…` : firstLine
}

function tomorrowDay(zone: string): string {
  const today = companyDay(new Date(), zone)
  const next = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000)
  return next.toISOString().slice(0, 10)
}

/**
 * Turns a decrypted chat message into a prospect task.
 * Always displays an explicit warning that the text leaves E2E encryption once saved.
 */
export function CreateTaskFromMessageDialog({
  message,
  onClose,
}: {
  message: ThreadRow | null
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const zone = companyTimeZone()

  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<ProspectOption | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [date, setDate] = useState(() => tomorrowDay(zone))
  const [time, setTime] = useState('09:00')
  const [priority, setPriority] = useState<Priority>('medium')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!message) return
    setQuery('')
    setSelected(null)
    setTitle(defaultTitle(message.body))
    setDescription(message.body)
    setDate(tomorrowDay(companyTimeZone()))
    setTime('09:00')
    setPriority('medium')
    setError(null)
  }, [message])

  const needle = query.trim()
  const prospects = useQuery({
    queryKey: ['prospects', 'message-task-picker', needle],
    queryFn: () =>
      api.get<{ rows: ProspectOption[] }>(
        `/api/prospects?kind=companies&pageSize=8${needle ? `&q=${encodeURIComponent(needle)}` : ''}`,
      ),
    enabled: Boolean(message) && !selected,
    staleTime: 30_000,
  })

  if (!message) return null

  const submit = async () => {
    if (!selected) return setError(t('messages:task.clientRequired'))
    if (!title.trim()) return setError(t('clients:sheet.schedule.titleRequired'))
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError(t('clients:sheet.schedule.dateRequired'))
    setError(null)
    setSaving(true)
    try {
      await api.post(`/api/prospects/${selected.id}/tasks`, {
        kind: 'task',
        title: title.trim(),
        description: description.trim() || null,
        dueAt: zonedInstant(date, time, zone).toISOString(),
        priority,
      })
      void queryClient.invalidateQueries({ queryKey: ['prospects', 'tasks'] })
      toast.success(t('clients:sheet.schedule.created'))
      onClose()
    } catch (err) {
      toastError(err as Error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('messages:task.title')}</DialogTitle>
        </DialogHeader>

        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-warning-text"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{t('messages:task.e2eWarning')}</p>
        </div>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <Field label={t('messages:task.client')}>
            {selected ? (
              <div className="flex h-control-md items-center justify-between rounded-md border border-input bg-muted/40 px-3 text-sm">
                <span className="truncate font-medium">{selected.name}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  onClick={() => setSelected(null)}
                  aria-label={t('common:actions.clear')}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('messages:task.clientSearch')}
                  autoFocus
                />
                {prospects.data && prospects.data.rows.length > 0 ? (
                  <ul className="max-h-36 overflow-y-auto rounded-md border bg-popover p-1 text-sm">
                    {prospects.data.rows.map((row) => (
                      <li key={row.id}>
                        <button
                          type="button"
                          onClick={() => setSelected(row)}
                          className="w-full rounded-sm px-2 py-1.5 text-left hover:bg-accent"
                        >
                          {row.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : prospects.isSuccess ? (
                  <p className="text-xs text-muted-foreground">{t('messages:task.noClients')}</p>
                ) : null}
              </div>
            )}
          </Field>

          <Field label={t('messages:task.titleField')}>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>

          <Field label={t('messages:task.description')}>
            <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label={t('clients:sheet.schedule.date')}>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label={t('clients:sheet.schedule.time')}>
              <TimeInput value={time} onChange={setTime} />
            </Field>
          </div>

          <Field label={t('clients:sheet.schedule.priority')}>
            <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {t(PRIORITY_LABEL[p])}
                </option>
              ))}
            </Select>
          </Field>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:actions.cancel')}
            </Button>
            <Button type="submit" disabled={saving}>
              {t('messages:task.confirm')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
