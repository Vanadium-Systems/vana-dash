import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/shared/components/ui/button'
import { Checkbox } from '@/shared/components/ui/checkbox'
import { useConfirm } from '@/shared/components/ui/confirm-dialog'
import { Field } from '@/shared/components/ui/field'
import { Textarea } from '@/shared/components/ui/textarea'
import { api } from '@/shared/lib/api'
import { t } from '@/shared/lib/i18n'

// Booking picker embedded on a client's site (docs-internal/booking-embed-v2.md): the switch, the
// sites allowed to frame it and the public token the snippet carries.

interface BookingEmbed {
  enabled: boolean
  publicToken: string | null
  allowedOrigins: string[]
}

const embedKey = ['booking', 'embed'] as const

function snippet(token: string): string {
  return `<div id="vana-booking"></div>\n<script src="${window.location.origin}/embed/loader.js" data-token="${token}" data-mode="inline" async></script>`
}

export function BookingEmbedSettings() {
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const embed = useQuery({ queryKey: embedKey, queryFn: () => api.get<BookingEmbed>('/api/booking/embed') })
  const [enabled, setEnabled] = useState(false)
  const [origins, setOrigins] = useState('')

  useEffect(() => {
    if (!embed.data) return
    setEnabled(embed.data.enabled)
    setOrigins(embed.data.allowedOrigins.join('\n'))
  }, [embed.data])

  const store = (data: BookingEmbed) => queryClient.setQueryData(embedKey, data)

  const save = useMutation({
    mutationFn: () => api.put<BookingEmbed>('/api/booking/embed', { enabled, allowedOrigins: origins.split('\n').map((line) => line.trim()).filter(Boolean) }),
    onSuccess: (data) => {
      store(data)
      toast.success(t('calendar:booking.embed.saved'))
    },
    onError: () => toast.error(t('calendar:booking.embed.saveFailed')),
  })
  const rotate = useMutation({
    mutationFn: () => api.post<BookingEmbed>('/api/booking/embed/token', {}),
    onSuccess: (data) => {
      store(data)
      toast.success(t('calendar:booking.embed.rotated'))
    },
    onError: () => toast.error(t('calendar:booking.embed.actionFailed')),
  })
  const revoke = useMutation({
    mutationFn: () => api.delete<void>('/api/booking/embed'),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: embedKey })
      toast.success(t('calendar:booking.embed.revoked'))
    },
    onError: () => toast.error(t('calendar:booking.embed.actionFailed')),
  })

  if (!embed.data) return null
  const token = embed.data.publicToken
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate()
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <h3 className="text-xs text-muted-foreground">{t('calendar:booking.embed.title')}</h3>
      <label className="flex items-center gap-2">
        <Checkbox checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        {t('calendar:booking.embed.enabled')}
      </label>
      <Field label={t('calendar:booking.embed.origins')} hint={t('calendar:booking.embed.originsHint')}>
        <Textarea rows={3} value={origins} onChange={(e) => setOrigins(e.target.value)} placeholder="https://client.ro" />
      </Field>
      <Button type="submit" disabled={save.isPending}>
        {t('calendar:booking.embed.save')}
      </Button>
      {token ? (
        <div className="space-y-2">
          <Field label={t('calendar:booking.embed.snippet')}>
            <Textarea readOnly rows={3} className="font-mono text-xs" value={snippet(token)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                void navigator.clipboard.writeText(snippet(token)).then(
                  () => toast.success(t('calendar:booking.embed.copied')),
                  () => toast.error(t('calendar:booking.embed.copyFailed')),
                )
              }
            >
              {t('calendar:booking.embed.copy')}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={rotate.isPending}
              onClick={() => void confirm({ title: t('calendar:booking.embed.rotateTitle'), consequence: t('calendar:booking.embed.rotateBody'), confirmLabel: t('calendar:booking.embed.rotate'), destructive: true }).then((ok) => ok && rotate.mutate())}
            >
              {t('calendar:booking.embed.rotate')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={revoke.isPending}
              onClick={() => void confirm({ title: t('calendar:booking.embed.revokeTitle'), consequence: t('calendar:booking.embed.revokeBody'), confirmLabel: t('calendar:booking.embed.revoke'), destructive: true }).then((ok) => ok && revoke.mutate())}
            >
              {t('calendar:booking.embed.revoke')}
            </Button>
          </div>
        </div>
      ) : null}
    </form>
  )
}
