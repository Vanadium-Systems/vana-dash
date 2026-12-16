import { normalizeForSearch } from '@/shared/lib/utils'

// @mentions in group conversations. The list of mentioned userIds travels inside the encrypted
// content (the server never sees it); the text keeps the literal "@Name", which is what these
// helpers match, so a mention the person edits away in the field is not sent.

export interface MentionTarget {
  id: string
  name: string
}

const WORD = '[\\p{L}\\p{N}]'

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** The "@query" being typed right before the caret, or null. "@" must start a word. */
export function openMention(beforeCaret: string): { start: number; query: string } | null {
  const match = /(^|\s)@([^\s@]*)$/.exec(beforeCaret)
  return match ? { start: match.index + match[1]!.length, query: match[2]! } : null
}

/** Members whose name, or any word of it, starts with the query (no case, no diacritics). */
export function matchMembers(targets: MentionTarget[], query: string, limit: number): MentionTarget[] {
  const needle = normalizeForSearch(query)
  return targets
    .filter((target) => normalizeForSearch(target.name).split(/\s+/).some((word) => word.startsWith(needle)))
    .slice(0, limit)
}

export interface BodyPart {
  text: string
  userId?: string
}

/** The body cut into plain text and "@Name" mentions of the given people; longest name wins on a tie. */
export function splitMentions(body: string, targets: MentionTarget[]): BodyPart[] {
  if (targets.length === 0) return [{ text: body }]
  const found: { start: number; end: number; userId: string }[] = []
  for (const target of targets) {
    const pattern = new RegExp(`(?<!${WORD})@${escapeRegExp(target.name)}(?!${WORD})`, 'gu')
    for (const match of body.matchAll(pattern)) found.push({ start: match.index!, end: match.index! + match[0].length, userId: target.id })
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end)
  const parts: BodyPart[] = []
  let cursor = 0
  for (const hit of found) {
    if (hit.start < cursor) continue
    if (hit.start > cursor) parts.push({ text: body.slice(cursor, hit.start) })
    parts.push({ text: body.slice(hit.start, hit.end), userId: hit.userId })
    cursor = hit.end
  }
  if (cursor < body.length) parts.push({ text: body.slice(cursor) })
  return parts
}

export function mentionedUserIds(body: string, targets: MentionTarget[]): string[] {
  return [...new Set(splitMentions(body, targets).flatMap((part) => (part.userId ? [part.userId] : [])))]
}
