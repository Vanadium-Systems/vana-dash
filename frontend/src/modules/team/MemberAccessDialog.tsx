import { useQuery } from '@tanstack/react-query'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog'
import { Skeleton } from '@/shared/components/ui/skeleton'
import { StatePill } from '@/shared/components/ui/state-pill'
import { memberName, type TeamMember } from '@/shared/hooks/use-team'
import { api } from '@/shared/lib/api'
import { t } from '@/shared/lib/i18n'

interface MemberAccessSummary {
  user: {
    id: string
    name: string
    email: string
    roleName: string | null
    roleKind: 'admin' | 'manager' | 'custom' | null
  }
  features: string[]
  mailboxes: Array<{
    email: string
    canSend: boolean
    emailDisabled: boolean
  }>
  archiveShares: Array<{
    folderId: string
    folderName: string
    level: 'view' | 'edit'
  }>
  calendarShares: Array<{
    ownerId: string
    ownerName: string
    level: 'view' | 'edit'
  }>
}

/** Read-only summary of what a team member can access: role, features, mailboxes, and shares. */
export function MemberAccessDialog({ member, onClose }: { member: TeamMember | null; onClose: () => void }) {
  const access = useQuery({
    queryKey: ['team', 'member-access', member?.id],
    queryFn: () => api.get<MemberAccessSummary>(`/api/team/members/${member!.id}/access`),
    enabled: member !== null,
  })

  const data = access.data
  const isAdmin = data?.user.roleKind === 'admin'

  return (
    <Dialog open={member !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('team:access.title', { name: member ? memberName(member) : '' })}</DialogTitle>
        </DialogHeader>

        {access.isPending ? (
          <div className="space-y-3 py-2" aria-busy="true">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : access.isError ? (
          <div className="space-y-2 py-4 text-sm">
            <p className="text-muted-foreground">{t('team:access.loadFailed')}</p>
            <Button variant="outline" size="sm" onClick={() => void access.refetch()}>
              {t('common:actions.retry')}
            </Button>
          </div>
        ) : data ? (
          <div className="space-y-5 text-sm">
            {/* Role */}
            <section className="space-y-1.5">
              <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t('common:labels.role')}</h3>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{data.user.roleName ?? '—'}</span>
                {data.user.roleKind ? (
                  <StatePill tone={isAdmin ? 'neutral' : 'neutral'}>{t(`team:access.roleKind.${data.user.roleKind}`)}</StatePill>
                ) : null}
              </div>
            </section>

            {/* Active features */}
            <section className="space-y-1.5">
              <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t('team:access.featuresTitle', { count: data.features.length })}
              </h3>
              {data.features.length === 0 ? (
                <p className="text-muted-foreground">{t('team:access.noFeatures')}</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {data.features.map((key) => (
                    <Badge key={key} variant="secondary">
                      {key}
                    </Badge>
                  ))}
                </div>
              )}
            </section>

            {/* Mailboxes */}
            <section className="space-y-1.5">
              <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t('team:labels.mailboxes')}</h3>
              {isAdmin ? (
                <p className="text-muted-foreground">{t('team:access.allMailboxesAdmin')}</p>
              ) : data.mailboxes.length === 0 ? (
                <p className="text-muted-foreground">{t('team:members.none')}</p>
              ) : (
                <ul className="space-y-1.5">
                  {data.mailboxes.map((box) => (
                    <li key={box.email} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-1.5">
                      <span>{box.email}</span>
                      <div className="flex items-center gap-1.5">
                        {box.emailDisabled ? (
                          <StatePill tone="warning">{t('team:members.emailDisabledOnRole')}</StatePill>
                        ) : box.canSend ? (
                          <StatePill tone="success">{t('team:access.canSend')}</StatePill>
                        ) : (
                          <StatePill tone="neutral">{t('team:access.readOnly')}</StatePill>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Archive shares */}
            <section className="space-y-1.5">
              <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t('team:access.archiveSharesTitle')}</h3>
              {data.archiveShares.length === 0 ? (
                <p className="text-muted-foreground">{t('team:access.noShares')}</p>
              ) : (
                <ul className="space-y-1.5">
                  {data.archiveShares.map((share) => (
                    <li key={share.folderId} className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5">
                      <span className="truncate">{share.folderName}</span>
                      <StatePill tone={share.level === 'edit' ? 'neutral' : 'neutral'}>
                        {t(`team:access.shareLevel.${share.level}`)}
                      </StatePill>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Calendar shares */}
            <section className="space-y-1.5">
              <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t('team:access.calendarSharesTitle')}</h3>
              {data.calendarShares.length === 0 ? (
                <p className="text-muted-foreground">{t('team:access.noShares')}</p>
              ) : (
                <ul className="space-y-1.5">
                  {data.calendarShares.map((share) => (
                    <li key={share.ownerId} className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5">
                      <span className="truncate">{share.ownerName}</span>
                      <StatePill tone={share.level === 'edit' ? 'neutral' : 'neutral'}>
                        {t(`team:access.shareLevel.${share.level}`)}
                      </StatePill>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('common:actions.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
