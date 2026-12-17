import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent, CardTitle } from '@/shared/components/ui/card'
import { Input } from '@/shared/components/ui/input'
import { Label } from '@/shared/components/ui/label'
import { api } from '@/shared/lib/api'
import { t } from '@/shared/lib/i18n'
import { toastError } from '@/shared/lib/errors'

interface HostSecuritySettings {
  egressGiBPerHour: number
}

export function HostSecurityCard() {
  const queryClient = useQueryClient()
  const settings = useQuery({
    queryKey: ['settings', 'host-security'],
    queryFn: () => api.get<HostSecuritySettings>('/api/monitoring/security-settings'),
  })
  const [draft, setDraft] = useState('')
  useEffect(() => {
    if (settings.data) setDraft(String(settings.data.egressGiBPerHour))
  }, [settings.data])

  const save = useMutation({
    mutationFn: (body: HostSecuritySettings) => api.put<HostSecuritySettings>('/api/monitoring/security-settings', body),
    onSuccess: (data) => {
      queryClient.setQueryData(['settings', 'host-security'], data)
      toast.success(t('common:states.saved'))
    },
    onError: (err) => toastError(err),
  })

  if (settings.isPending || !settings.data) return null

  const value = Number(draft.replace(',', '.'))
  const valid = Number.isFinite(value) && value > 0

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <CardTitle className="text-base">{t('settings:hostSecurity.title')}</CardTitle>
        <p className="text-sm text-muted-foreground">{t('settings:hostSecurity.hint')}</p>
        <div className="max-w-xs space-y-1.5">
          <Label htmlFor="egress-limit">{t('settings:hostSecurity.egressLimit')}</Label>
          <Input id="egress-limit" inputMode="decimal" value={draft} onChange={(e) => setDraft(e.target.value)} />
        </div>
        <Button disabled={save.isPending || !valid} onClick={() => save.mutate({ egressGiBPerHour: value })}>
          {t('common:actions.save')}
        </Button>
      </CardContent>
    </Card>
  )
}
