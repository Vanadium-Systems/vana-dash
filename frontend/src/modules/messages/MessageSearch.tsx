import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Highlight } from '@/shared/components/Highlight'
import { EmptyState } from '@/shared/components/ui/empty-state'
import { formatDateTime } from '@/shared/lib/format'
import { memberName } from '@/shared/hooks/use-team'
import { t } from '@/shared/lib/i18n'
import type { ChatConversation } from '@/shared/lib/types'
import { ChatAvatar } from './ChatAvatar'
import { conversationTitle } from './ConversationList'
import { useE2E } from './crypto/E2EProvider'
import { fragmentAround, groupByConversation, searchPlain, SEARCH_LIMIT, type ConversationHits } from './search'

/** Results of the search across conversations, grouped by conversation; a hit opens the thread at that message. */
export function MessageSearchResults({ term, meId, conversations }: { term: string; meId: string; conversations: ChatConversation[] }) {
  const { engine } = useE2E()
  const navigate = useNavigate()
  const results = useQuery({
    queryKey: ['chat', 'search-all', term],
    enabled: Boolean(engine),
    // Messages are decrypted all the time: a repeated search must read the store again.
    staleTime: 0,
    gcTime: 0,
    queryFn: async () => {
      const hits = searchPlain(await engine!.decryptedAll(), term)
      return { count: hits.length, groups: groupByConversation(hits) }
    },
  })

  if (results.isPending) return <p className="p-4 text-sm text-muted-foreground">{t('common:states.loading')}</p>
  const known = new Map(conversations.map((conversation) => [conversation.id, conversation]))
  // A conversation this person left still has its decrypted messages in the store; it is not theirs to open.
  const groups = (results.data?.groups ?? []).filter((group): group is ConversationHits => known.has(group.conversationId))
  if (groups.length === 0) return <EmptyState kind="filtered" title={t('messages:list.searchNoResults')} className="py-6" />

  return (
    <div>
      {groups.map((group) => {
        const conversation = known.get(group.conversationId)!
        const title = conversationTitle(conversation, meId)
        const other = conversation.kind === 'dm' ? conversation.members.find((m) => m.id !== meId) : undefined
        return (
          <section key={group.conversationId} aria-label={title}>
            <div className="flex items-center gap-2 px-3 pb-1 pt-3">
              <ChatAvatar size="sm" name={title} group={conversation.kind === 'group'} userId={other?.id} />
              <h3 className="min-w-0 flex-1 truncate text-sm font-medium">{title}</h3>
              <span className="shrink-0 text-xs text-muted-foreground">{t('messages:list.searchHits', { count: group.hits.length })}</span>
            </div>
            <ul>
              {group.hits.map((hit) => {
                const author = conversation.members.find((m) => m.id === hit.authorUserId)
                return (
                  <li key={hit.messageId}>
                    {/* native: list row */}
                    <button
                      type="button"
                      onClick={() => navigate(`/messages/${group.conversationId}?m=${hit.messageId}`, { state: { fromList: true } })}
                      className="w-full px-3 py-1.5 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
                        <span className="truncate font-medium text-foreground">{hit.authorUserId === meId ? t('messages:thread.you') : author ? memberName(author) : '?'}</span>
                        {hit.createdAt ? (
                          <time dateTime={hit.createdAt} className="shrink-0 tnum">
                            {formatDateTime(hit.createdAt)}
                          </time>
                        ) : null}
                      </span>
                      <span className="line-clamp-2 break-words text-sm">
                        <Highlight text={fragmentAround(hit.body, term)} query={term} />
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
      {(results.data?.count ?? 0) >= SEARCH_LIMIT ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">{t('messages:list.searchCapped', { count: SEARCH_LIMIT })}</p>
      ) : null}
    </div>
  )
}
