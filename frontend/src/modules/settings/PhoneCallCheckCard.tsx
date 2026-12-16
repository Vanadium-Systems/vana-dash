import { PhoneCall, Settings } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent, CardTitle } from '@/shared/components/ui/card'
import { t } from '@/shared/lib/i18n'
import {
  hasNativeCall,
  nativeFullScreenAllowed,
  openNativeFullScreenSettings,
} from '@/shared/lib/native-call'

/**
 * Android APK-only card in Settings that checks the full-screen call intent
 * permission (Android 14+) and reminds the user about background battery limits.
 */
export function PhoneCallCheckCard() {
  const [allowed, setAllowed] = useState<boolean | null>(null)

  const check = useCallback(() => {
    void nativeFullScreenAllowed().then(setAllowed)
  }, [])

  useEffect(() => {
    if (!hasNativeCall) return
    check()
    const onVisibility = () => {
      if (document.visibilityState === 'visible') check()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [check])

  if (!hasNativeCall) return null

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PhoneCall className="h-4 w-4 text-primary" />
            <CardTitle className="text-base">{t('settings:phoneCheck.title')}</CardTitle>
          </div>
          {allowed !== null ? (
            <Badge variant={allowed ? 'success' : 'warning'}>
              {t(allowed ? 'settings:phoneCheck.statusOk' : 'settings:phoneCheck.statusAction')}
            </Badge>
          ) : null}
        </div>

        <p className="text-sm text-muted-foreground">
          {allowed === false
            ? t('settings:phoneCheck.fullScreenMissing')
            : t('settings:phoneCheck.fullScreenOk')}
        </p>

        {allowed === false ? (
          <div>
            <Button variant="outline" onClick={openNativeFullScreenSettings}>
              <Settings className="h-4 w-4" />
              {t('settings:phoneCheck.openSettings')}
            </Button>
          </div>
        ) : null}

        <p className="text-xs text-muted-foreground">
          {t('settings:phoneCheck.batteryNote')}
        </p>
      </CardContent>
    </Card>
  )
}
