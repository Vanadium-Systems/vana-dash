import type { QueryClient } from '@tanstack/react-query'
import { api } from '@/shared/lib/api'
import { t } from '@/shared/lib/i18n'
import type { ChatConversation, ChatMessage } from '@/shared/lib/types'
import { rememberSent, seedPlainCache, type ResolvedAttachment } from './crypto/E2EProvider'
import type { AttachmentKey, E2EEngine, MessageContent } from './crypto/engine'
import { downloadDecrypted, uploadEncrypted } from './crypto/files'

/**
 * Sends a copy of a message to another conversation, encrypted for that conversation's members
 * like any other message. A file is downloaded, decrypted and uploaded again under a new key:
 * the server only links files the sender uploaded and a Megolm key is per conversation, so the
 * original cannot be reused. Old files sent before encryption have no key here and are left out
 * (`skippedFiles`).
 */
export async function forwardMessage(
  engine: E2EEngine | null,
  queryClient: QueryClient,
  target: ChatConversation,
  source: { body: string; attachments: ResolvedAttachment[] },
): Promise<{ skippedFiles: number }> {
  if (engine?.currentStatus !== 'ready') throw new Error(t('messages:e2e.notReady'))
  const keys: AttachmentKey[] = []
  let skippedFiles = 0
  for (const attachment of source.attachments) {
    if (!attachment.key) {
      skippedFiles++
      continue
    }
    const blob = await downloadDecrypted(attachment.key)
    const uploaded = await uploadEncrypted(new File([blob], attachment.key.name, { type: attachment.key.type }))
    // A voice note keeps its length, which lives on the key.
    const durationSec = (attachment.key as AttachmentKey & { durationSec?: number }).durationSec
    const key = durationSec ? { ...uploaded, durationSec } : uploaded
    keys.push(key)
  }
  if (source.body === '' && keys.length === 0) throw new Error(t('messages:forward.nothing'))

  const content: MessageContent = { body: source.body, attachments: keys, forwarded: true }
  const encrypted = await engine.encrypt(
    target.id,
    target.members.map((member) => member.id),
    content,
  )
  rememberSent(encrypted, content)
  const saved = await api.post<ChatMessage>(`/api/chat/conversations/${target.id}/messages`, {
    body: '',
    clientId: crypto.randomUUID(),
    attachmentIds: keys.map((key) => key.id),
    refs: [],
    encrypted,
  })
  seedPlainCache(queryClient, saved, content)
  void queryClient.invalidateQueries({ queryKey: ['chat', 'messages', target.id] })
  void queryClient.invalidateQueries({ queryKey: ['chat', 'conversations'] })
  return { skippedFiles }
}
