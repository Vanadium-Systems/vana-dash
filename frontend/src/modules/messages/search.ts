import { highlightRanges } from '@/shared/components/Highlight'
import { normalizeForSearch } from '@/shared/lib/utils'
import type { PlainRecord } from './crypto/engine'

// Search across every conversation, on this device: the server holds only ciphertext, so the
// text comes from the store of messages this device has already decrypted.

export const SEARCH_LIMIT = 200
export const SEARCH_MIN_CHARS = 2

export interface MessageHit {
  messageId: string
  conversationId: string
  authorUserId: string
  createdAt: string
  body: string
}

export interface ConversationHits {
  conversationId: string
  hits: MessageHit[]
}

/**
 * One record per message: the newest version (an edit is a record of its own, stamped with `editedAt`).
 * A deleted message has no record left (`forgetMessage`), the same as a deletedAt row in the thread.
 */
export function latestVersions(records: PlainRecord[]): PlainRecord[] {
  const latest = new Map<string, PlainRecord>()
  for (const record of records) {
    const kept = latest.get(record.messageId)
    if (!kept || (record.editedAt ?? '') > (kept.editedAt ?? '')) latest.set(record.messageId, record)
  }
  return [...latest.values()]
}

/** Newest first, at most `limit`. Only the latest version of a message can match. */
export function searchPlain(records: PlainRecord[], query: string, limit = SEARCH_LIMIT): MessageHit[] {
  const needle = normalizeForSearch(query.trim())
  if (needle.length < SEARCH_MIN_CHARS) return []
  const byMessage = new Map<string, MessageHit>()
  for (const record of latestVersions(records)) {
    if (!record.body || !normalizeForSearch(record.body).includes(needle)) continue
    byMessage.set(record.messageId, {
      messageId: record.messageId,
      conversationId: record.conversationId,
      authorUserId: record.authorUserId,
      createdAt: record.createdAt ?? '',
      body: record.body,
    })
  }
  return [...byMessage.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit)
}

/** Hits (already newest first) grouped by conversation; the conversation with the newest hit comes first. */
export function groupByConversation(hits: MessageHit[]): ConversationHits[] {
  const groups = new Map<string, ConversationHits>()
  for (const hit of hits) {
    const group = groups.get(hit.conversationId)
    if (group) group.hits.push(hit)
    else groups.set(hit.conversationId, { conversationId: hit.conversationId, hits: [hit] })
  }
  return [...groups.values()]
}

/** A stretch of the body around the first match, with an ellipsis where it was cut. */
export function fragmentAround(body: string, query: string, radius = 50): string {
  const first = highlightRanges(body, query)[0]
  if (!first || body.length <= radius * 2) return body
  const start = Math.max(0, first[0] - radius)
  const end = Math.min(body.length, first[1] + radius)
  return `${start > 0 ? '…' : ''}${body.slice(start, end)}${end < body.length ? '…' : ''}`
}
