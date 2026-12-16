import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/shared/components/ui/button'
import { api } from '@/shared/lib/api'
import { formatDateTime } from '@/shared/lib/format'
import { t, type TKey } from '@/shared/lib/i18n'

type Folder = 'inbox' | 'spam' | 'archive' | 'trash'
interface Proposal {
  id: string
  toolName: 'move_email'
  snapshotHash: string
  expiresAt: string
  payload: { message_id: string; folder: Folder }
  target?: { subject: string; fromAddress: string; folder: string }
}
const queryKey = ['assistant', 'mcp-proposals'] as const

export function McpProposals() {
  const queryClient = useQueryClient()
  const proposals = useQuery({ queryKey, queryFn: () => api.get<Proposal[]>('/api/assistant/actions/mcp') })
  const decision = useMutation({
    mutationFn: ({ proposal, action }: { proposal: Proposal; action: 'confirm' | 'reject' }) =>
      api.post(`/api/assistant/actions/mcp/${proposal.id}/${action}`, { snapshotHash: proposal.snapshotHash }),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  })
  return (
    <section className="max-h-72 shrink-0 space-y-3 overflow-y-auto rounded-lg border p-4" aria-label={t('assistant:proposals.title')}>
      <h2 className="text-sm font-medium">{t('assistant:proposals.title')}</h2>
      {proposals.isPending ? <p className="text-sm text-muted-foreground" role="status">{t('common:states.loading')}</p> : null}
      {proposals.isError ? <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
        <span>{t('assistant:proposals.loadFailed')}</span>
        <Button size="sm" variant="outline" onClick={() => void proposals.refetch()}>{t('common:actions.retry')}</Button>
      </div> : null}
      {decision.isError ? <p className="text-sm text-destructive" role="alert">{t('assistant:proposals.decisionFailed')}</p> : null}
      {proposals.data?.length === 0 ? <p className="text-sm text-muted-foreground">{t('assistant:proposals.empty')}</p> : null}
      {proposals.data?.map((proposal) => <div key={proposal.id} className="space-y-2 border-t pt-3 text-sm">
        <p className="font-medium">{t('assistant:proposals.moveEmail')}</p>
        {proposal.target ? <p className="break-words">{proposal.target.subject} · {proposal.target.fromAddress}</p> : null}
        {proposal.target ? <p>{t('assistant:proposals.currentFolder')}: {t(`email:folders.${proposal.target.folder}` as TKey, { defaultValue: proposal.target.folder })}</p> : null}
        <p className="break-all text-muted-foreground">{t('assistant:proposals.messageId')}: {proposal.payload.message_id}</p>
        <p>{t('assistant:proposals.destination')}: {t(`email:folders.${proposal.payload.folder}`)}</p>
        <p className="text-muted-foreground">{t('assistant:proposals.expires')}: {formatDateTime(proposal.expiresAt)}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={decision.isPending || !proposal.target} onClick={() => decision.mutate({ proposal, action: 'confirm' })}>{t('assistant:approve')}</Button>
          <Button size="sm" variant="outline" disabled={decision.isPending} onClick={() => decision.mutate({ proposal, action: 'reject' })}>{t('assistant:reject')}</Button>
        </div>
      </div>)}
    </section>
  )
}
