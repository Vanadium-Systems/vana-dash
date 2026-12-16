import { Clock } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/shared/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/shared/components/ui/dropdown-menu'
import { Field } from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import { companyTimeZone, formatDateTime } from '@/shared/lib/format'
import { t } from '@/shared/lib/i18n'
import { toDatetimeLocalValue } from '@/modules/calendar/date-utils'

export interface SnoozeOption {
  key: 'laterToday' | 'tomorrow' | 'nextWeek'
  at: Date
}

function zoneParts(date: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
      .formatToParts(date)
      .map((part) => [part.type, Number(part.value)]),
  )
  return {
    year: parts.year!,
    month: parts.month!,
    day: parts.day!,
    hour: parts.hour!,
    minute: parts.minute!,
    second: parts.second!,
  }
}

function zoneOffsetMs(ms: number, timeZone: string): number {
  const p = zoneParts(new Date(ms), timeZone)
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return wallAsUtc - Math.floor(ms / 1000) * 1000
}

/** Wall-clock `hour:00` in `timeZone`, `daysAhead` calendar days after `now`'s date in `timeZone`. */
function zonedAt(now: Date, daysAhead: number, hour: number, timeZone: string): Date {
  const p = zoneParts(now, timeZone)
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day + daysAhead, hour, 0, 0, 0)
  const first = wallAsUtc - zoneOffsetMs(wallAsUtc, timeZone)
  return new Date(wallAsUtc - zoneOffsetMs(first, timeZone))
}

/** Ready snooze choices in the company time zone: later today (18:00, before 17:00), tomorrow 09:00, next Monday 09:00. */
export function snoozeOptions(now: Date, timeZone: string = companyTimeZone()): SnoozeOption[] {
  const p = zoneParts(now, timeZone)
  const dayOfWeek = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay()
  const untilMonday = ((8 - dayOfWeek) % 7) || 7
  const options: SnoozeOption[] = []
  if (p.hour < 17) options.push({ key: 'laterToday', at: zonedAt(now, 0, 18, timeZone) })
  options.push({ key: 'tomorrow', at: zonedAt(now, 1, 9, timeZone) })
  options.push({ key: 'nextWeek', at: zonedAt(now, untilMonday, 9, timeZone) })
  return options
}

/** The "snooze" button: a menu of ready times plus a date picker. `onSnooze` gets an ISO time. */
export function SnoozeMenu({
  onSnooze,
  disabled,
  triggerClassName,
}: {
  onSnooze: (untilIso: string) => void
  disabled?: boolean
  /** The list row's hover actions use a borderless icon instead of the outline button. */
  triggerClassName?: string
}) {
  const [picking, setPicking] = useState(false)
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          className={triggerClassName ?? 'inline-flex h-control-md items-center justify-center rounded-md border border-input bg-card px-2.5 hover:bg-accent disabled:opacity-50'}
        >
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sr-only">{t('email:snooze.title')}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {snoozeOptions(new Date()).map((option) => (
            <DropdownMenuItem key={option.key} onClick={() => !disabled && onSnooze(option.at.toISOString())}>
              <span className="flex-1">{t(`email:snooze.${option.key}`)}</span>
              <span className="text-xs text-muted-foreground">{formatDateTime(option.at)}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem
            onClick={() => {
              const tomorrow = snoozeOptions(new Date()).find((option) => option.key === 'tomorrow')
              setValue(tomorrow ? toDatetimeLocalValue(tomorrow.at) : '')
              setError(null)
              setPicking(true)
            }}
          >
            {t('email:snooze.pick')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {picking ? (
        <Dialog open onOpenChange={(open) => !open && setPicking(false)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('email:snooze.title')}</DialogTitle>
            </DialogHeader>
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                const until = new Date(value)
                if (!value || Number.isNaN(until.getTime()) || until <= new Date()) return setError(t('email:snooze.future'))
                onSnooze(until.toISOString())
                setPicking(false)
              }}
            >
              <Field label={t('email:snooze.until')} error={error}>
                <Input id="snooze-until" type="datetime-local" value={value} onChange={(e) => setValue(e.target.value)} />
              </Field>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setPicking(false)}>
                  {t('common:actions.cancel')}
                </Button>
                <Button type="submit" disabled={disabled}>{t('email:snooze.confirm')}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  )
}
