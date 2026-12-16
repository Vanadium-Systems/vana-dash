import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/shared/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog'
import { useLiveChatConversations } from '@/shared/hooks/use-chat'
import { toastError } from '@/shared/lib/errors'
import { t } from '@/shared/lib/i18n'
import type { ResolvedAttachment } from './crypto/E2EProvider'
import { useE2E } from './crypto/E2EProvider'
import { ChatAvatar } from './ChatAvatar'
import { conversationTitle } from './ConversationList'
import { forwardMessage } from './forward'

/** Picks the conversation a message is forwarded to; the current one is allowed (a copy further down). */
export function ForwardDialog({
  message,
  meId,
  onClose,
}: {
  message: { body: string; attachments: ResolvedAttachment[] }
  meId: string
  onClose: () => void
}) {
  const conversations = useLiveChatConversations()
  const queryClient = useQueryClient()
  const { engine } = useE2E()
  const [sendingTo, setSendingTo] = useState<string | null>(null)

  const forward = async (conversationId: string) => {
    const target = conversations.data?.find((c) => c.id === conversationId)
    if (!target) return
    setSendingTo(conversationId)
    try {
      const { skippedFiles } = await forwardMessage(engine, queryClient, target, message)
      toast.success(t('messages:forward.done', { name: conversationTitle(target, meId) }))
      if (skippedFiles > 0) toast.warning(t('messages:forward.skippedFiles', { count: skippedFiles }))
      onClose()
    } catch (err) {
      toastError(err)
      setSendingTo(null)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('messages:forward.title')}</DialogTitle>
        </DialogHeader>
        {conversations.isPending ? (
          <p className="text-sm text-muted-foreground">{t('common:states.loading')}</p>
        ) : (conversations.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('messages:forward.noConversations')}</p>
        ) : (
          <ul className="max-h-80 overflow-y-auto">
            {conversations.data!.map((conversation) => {
              const title = conversationTitle(conversation, meId)
              const other = conversation.kind === 'dm' ? conversation.members.find((m) => m.id !== meId) : undefined
              return (
                <li key={conversation.id}>
                  <Button variant="ghost" disabled={sendingTo !== null} onClick={() => void forward(conversation.id)} className="w-full justify-start gap-3">
                    <ChatAvatar size="sm" name={title} group={conversation.kind === 'group'} userId={other?.id} />
                    <span className="min-w-0 truncate">{title}</span>
                    {sendingTo === conversation.id ? <span className="ml-auto text-xs text-muted-foreground">{t('common:states.sending')}</span> : null}
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
