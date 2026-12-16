import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Info, Phone, Search, Video } from 'lucide-react'
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { generateCallKey, saveCallKey } from '@/modules/calls/call-keys'
import type { CallKind } from '@/modules/calls/types'
import { FileViewer } from '@/shared/components/FileViewer'
import { useChatStream } from '@/shared/components/chat/ChatStreamProvider'
import { Button } from '@/shared/components/ui/button'
import { Skeleton } from '@/shared/components/ui/skeleton'
import { useChatTyping } from '@/shared/hooks/use-chat'
import { useHotkeys } from '@/shared/hooks/use-hotkeys'
import { useMe } from '@/shared/hooks/use-me'
import { useUrlState } from '@/shared/hooks/use-url-state'
import { api } from '@/shared/lib/api'
import { t } from '@/shared/lib/i18n'
import { motionLevel } from '@/shared/lib/motion'
import type { ChatConversation, ChatMessage, ChatMessageRef, ChatReceipt, ChatReplyPreview } from '@/shared/lib/types'
import { useLocation, useNavigate } from 'react-router-dom'
import { Composer, type ComposerHandle } from './Composer'
import { CreateTaskFromMessageDialog } from './CreateTaskFromMessageDialog'
import { ForwardDialog } from './ForwardDialog'
import { ChatAvatar } from './ChatAvatar'
import { ConversationPanel } from './ConversationPanel'
import { conversationTitle, presenceLabel } from './ConversationList'
import { DaySeparator, dayKey } from './DaySeparator'
import { JumpToBottom } from './JumpToBottom'
import { MessageBubble, type ReceiptState, type ThreadRow } from './MessageBubble'
import { MessageInfoDialog } from './MessageInfo'
import { NewMessagesLine } from './NewMessagesLine'
import { useThreadMessages } from './useThreadMessages'
import { seedPlainCache, useDecryptedRows, useE2E, type ResolvedAttachment } from './crypto/E2EProvider'
import { saveDecrypted } from './crypto/files'
import { ChangedKeysNotice } from './crypto/E2ESetup'
import { useLegacyReencryption } from './crypto/legacy'
import { useAttachmentUrl } from './crypto/useAttachmentUrl'
import { useMinuteTick } from '@/shared/hooks/use-minute-tick'
import { toastError } from '@/shared/lib/errors'

// The thread: bubbles as in WhatsApp (yours on the right), the behaviour of Slack around them:
// keyboard, a menu with shortcuts, "typing…" on a reserved line, jumping to a date. A series
// (same author, under 5 minutes) sits close and only its first bubble gets the corner and, in a
// group, the author's name. No animation on arrival: it happens dozens of times a day.

const SERIES_WINDOW_MS = 5 * 60 * 1000
const HIGHLIGHT_MS = 1500
// What a deleted message waits for before the server delete runs, the length of the undo toast.
const UNDO_MS = 6000

export function ThreadView({ conversation, meId, onBack, drafts }: { conversation: ChatConversation; meId: string; onBack?: () => void; drafts?: Map<string, string> }) {
  const thread = useThreadMessages(conversation.id)
  useMinuteTick()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const e2e = useE2E()
  const [startingCall, setStartingCall] = useState(false)
  const { status } = useChatStream()
  const { can } = useMe()
  const canCreateTask = can('clienti.prospectare')
  const typingByConversation = useChatTyping()
  const [panel, setPanel] = useUrlState('panel')
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<ComposerHandle>(null)
  const rowRefs = useRef(new Map<string, HTMLDivElement>())
  // Pinned to the end until the person scrolls up. A ref: the observers read it without re-subscribing.
  const pinnedRef = useRef(true)
  const [farFromEnd, setFarFromEnd] = useState(false)
  const [missed, setMissed] = useState(0)
  const [viewing, setViewing] = useState<ResolvedAttachment | null>(null)
  const [replyTo, setReplyTo] = useState<ChatReplyPreview | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [infoFor, setInfoFor] = useState<string | null>(null)
  const [forwarding, setForwarding] = useState<ThreadRow | null>(null)
  const [taskFor, setTaskFor] = useState<ThreadRow | null>(null)
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set())
  const pendingDeletes = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  const memberName = useCallback(
    (userId: string) => {
      if (userId === meId) return t('messages:thread.you')
      const member = conversation.members.find((m) => m.id === userId)
      return member ? (member.displayName ?? member.email) : '?'
    },
    [conversation.members, meId],
  )

  const rawRows = useMemo<ThreadRow[]>(
    () => [
      ...thread.messages.filter((m) => !hiddenIds.has(m.id)).map((message) => ({ ...message, pending: null, error: null })),
      // A pending row whose saved copy has arrived (POST answer or stream) is the same message.
      ...thread.pending
        .filter((message) => !thread.messages.some((m) => m.clientId === message.clientId))
        .map((message) => ({
        clientId: message.clientId,
        conversationId: conversation.id,
        authorUserId: meId,
        authorName: t('messages:thread.you'),
        body: message.body,
        attachments: message.attachments,
        replyTo: message.replyTo,
        mentions: message.input.mentions,
        reactions: [],
        refs: (message.input.refs ?? []).map((ref) => ({
          id: `${message.clientId}-${ref.type}-${ref.id}`,
          type: ref.type,
          refId: null,
          state: 'snapshot' as const,
          canOpen: false,
          card: { title: ref.title },
        })),
        createdAt: message.createdAt,
        editedAt: null,
        deletedAt: null,
        pending: message.status,
        error: message.error,
      })),
    ],
    [conversation.id, hiddenIds, meId, thread.messages, thread.pending],
  )
  // Text and file names as this device decrypted them; everything below reads `body` as before.
  const rows: ThreadRow[] = useDecryptedRows(rawRows)
  const memberIds = useMemo(() => conversation.members.map((m) => m.id), [conversation.members])
  const mentionTargets = useMemo(() => conversation.members.map((m) => ({ id: m.id, name: m.displayName ?? m.email })), [conversation.members])
  useLegacyReencryption(conversation.id, memberIds, thread.messages, meId)

  // The "New" line: before the first message from someone else after the watermark of the opening.
  const newLine = useMemo(() => {
    // A reply means what came before it was seen, even when the watermark did not move (answered
    // from the phone's notification, or on another device).
    const lastOwn = rows.findLastIndex((r) => r.authorUserId === meId)
    if (thread.openedReadId === null) {
      const index = rows.findIndex((r, i) => i > lastOwn && r.id && r.authorUserId !== meId)
      return conversation.unreadCount > 0 && index >= 0 ? { index, count: rows.length - index } : null
    }
    const readAt = Math.max(rows.findIndex((r) => r.id === thread.openedReadId), lastOwn)
    if (readAt < 0) return null
    const index = rows.findIndex((r, i) => i > readAt && r.id && r.authorUserId !== meId)
    return index >= 0 ? { index, count: rows.slice(index).filter((r) => r.authorUserId !== meId).length } : null
    // Fixed once the thread opens: the count must not grow as messages come in.
  }, [thread.openedReadId, thread.isPending])

  // Read while the thread is open; a detached window is not the end of the conversation.
  const lastLiveId = thread.detached ? undefined : rows.filter((r) => r.id).at(-1)?.id
  useEffect(() => {
    if (!lastLiveId || conversation.unreadCount === 0) return
    void api.post(`/api/chat/conversations/${conversation.id}/read`, { messageId: lastLiveId }).catch(() => undefined)
  }, [conversation.id, conversation.unreadCount, lastLiveId])

  const scrollToEnd = useCallback(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [])

  // On opening: to the "New" line when there is one, otherwise to the end.
  const opened = useRef(false)
  useLayoutEffect(() => {
    if (opened.current || thread.isPending) return
    opened.current = true
    const target = newLine ? rows[newLine.index]?.id : undefined
    const el = target ? rowRefs.current.get(target) : undefined
    const pane = scrollRef.current
    if (el && pane) {
      pane.scrollTop = el.offsetTop - 48
      // A short run of new messages fits on the screen: that is the end, and it stays pinned.
      pinnedRef.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 80
    } else {
      scrollToEnd()
    }
  }, [newLine, rows, scrollToEnd, thread.isPending])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let lastTop = el.scrollTop
    const onScroll = () => {
      const distance = el.scrollHeight - el.scrollTop - el.clientHeight
      // Only the reader scrolling up unpins. Photos that load after the jump to the end grow the
      // thread before this event fires, and measuring the distance alone then read as "scrolled
      // up": a long conversation opened somewhere above its end.
      const scrolledUp = el.scrollTop < lastTop - 2
      lastTop = el.scrollTop
      pinnedRef.current = distance < 80 || (pinnedRef.current && !scrolledUp)
      // Any distance a reader would scroll back, not a whole screen: short threads need it too.
      setFarFromEnd(distance > 160)
      if (pinnedRef.current) setMissed(0)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    // Photos load after the text and the phone keyboard shrinks the pane: while pinned, both
    // keep the last message in view.
    const observer = new ResizeObserver(() => {
      if (pinnedRef.current && !thread.detached) scrollToEnd()
    })
    observer.observe(el)
    if (contentRef.current) observer.observe(contentRef.current)
    return () => {
      el.removeEventListener('scroll', onScroll)
      observer.disconnect()
    }
  }, [scrollToEnd, thread.isPending, thread.detached])

  const lastAuthorId = rows.at(-1)?.authorUserId
  const rowCount = rows.length
  const previousCount = useRef(rowCount)
  useEffect(() => {
    const grew = rowCount > previousCount.current
    previousCount.current = rowCount
    if (!grew || thread.detached) return
    // Your own message always brings you down to it, even after scrolling up.
    if (pinnedRef.current || lastAuthorId === meId) {
      pinnedRef.current = true
      scrollToEnd()
      setMissed(0)
    } else {
      setMissed((count) => count + 1)
    }
  }, [rowCount, lastAuthorId, meId, scrollToEnd, thread.detached])

  const reveal = useCallback((messageId: string) => {
    // After the window renders: centre the message and light it up.
    requestAnimationFrame(() => {
      const el = rowRefs.current.get(messageId)
      if (!el) return
      pinnedRef.current = false
      el.scrollIntoView({ block: 'center', behavior: motionLevel() === 'full' ? 'smooth' : 'auto' })
      setHighlightId(messageId)
      setTimeout(() => setHighlightId((current) => (current === messageId ? null : current)), HIGHLIGHT_MS)
    })
  }, [])

  const jump = useCallback(
    async (target: { messageId: string } | { date: string }) => {
      try {
        const id = await thread.jumpTo(target)
        if (id) setTimeout(() => reveal(id), 0)
      } catch (err) {
        toastError(err)
      }
    },
    [reveal, thread],
  )

  // Arriving from the search across conversations: `?m=<messageId>` opens the thread at that message.
  const [jumpTarget, setJumpTarget] = useUrlState('m')
  useEffect(() => {
    if (!jumpTarget || thread.isPending) return
    setJumpTarget('')
    void jump({ messageId: jumpTarget })
  }, [jumpTarget, thread.isPending, jump, setJumpTarget])

  const goToLatest = () => {
    if (thread.detached) thread.returnToLatest()
    pinnedRef.current = true
    setMissed(0)
    requestAnimationFrame(() =>
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: motionLevel() === 'full' ? 'smooth' : 'auto' }),
    )
  }

  const loadOlder = async () => {
    const el = scrollRef.current
    const before = el ? el.scrollHeight - el.scrollTop : 0
    await thread.loadOlder()
    // Keep the message under the reader's eyes where it was.
    requestAnimationFrame(() => {
      if (el) el.scrollTop = el.scrollHeight - before
    })
  }

  // Deleting hides the message at once and runs the delete when the undo window closes, or
  // when the page goes away, so the reactions and cards really go with it.
  const flushDelete = useCallback(
    (messageId: string, keepalive = false) => {
      const timer = pendingDeletes.current.get(messageId)
      if (!timer) return
      clearTimeout(timer)
      pendingDeletes.current.delete(messageId)
      if (keepalive) {
        void fetch(`/api/chat/messages/${messageId}`, { method: 'DELETE', keepalive: true, credentials: 'same-origin' })
        return
      }
      thread.remove(messageId).catch((err: Error) => {
        setHiddenIds((current) => new Set([...current].filter((id) => id !== messageId)))
        toastError(err)
      })
    },
    [thread],
  )
  useEffect(() => {
    const deletes = pendingDeletes.current
    const flushAll = () => [...deletes.keys()].forEach((id) => flushDelete(id, true))
    window.addEventListener('pagehide', flushAll)
    return () => {
      window.removeEventListener('pagehide', flushAll)
      flushAll()
    }
  }, [flushDelete])

  const deleteMessage = (messageId: string) => {
    setHiddenIds((current) => new Set(current).add(messageId))
    setFocusedId(null)
    pendingDeletes.current.set(
      messageId,
      setTimeout(() => flushDelete(messageId), UNDO_MS),
    )
    toast.success(t('messages:actions.deleted'), {
      duration: UNDO_MS,
      action: {
        label: t('common:undo.action'),
        onClick: () => {
          const timer = pendingDeletes.current.get(messageId)
          if (timer) clearTimeout(timer)
          pendingDeletes.current.delete(messageId)
          setHiddenIds((current) => new Set([...current].filter((id) => id !== messageId)))
        },
      },
    })
  }

  const startReply = (row: ThreadRow) => {
    if (!row.id) return
    setReplyTo({
      id: row.id,
      authorUserId: row.authorUserId,
      authorName: row.authorName,
      // Already decrypted: only the composer's bar and the pending row show it.
      body: row.body.slice(0, 200),
      encrypted: null,
      hasAttachment: row.attachments.length > 0,
      deleted: false,
    })
    composerRef.current?.focus()
  }

  // A company page (Clienți, Facturi) is granted by role: the request goes to whoever manages
  // the team, in a DM. Anything personal is shared by its owner, so the request is a reply.
  const requestAccess = async (row: ThreadRow, refItem: ChatMessageRef) => {
    const grantor = refItem.grantors?.[0]
    if (!grantor) {
      startReply(row)
      composerRef.current?.prefill(t('messages:refs.requestAccessText', { title: refItem.card.title }))
      return
    }
    try {
      const { id } = await api.post<{ id: string }>('/api/chat/conversations', { kind: 'dm', userId: grantor.userId })
      const text = t('messages:refs.requestAccessAdminText', { title: refItem.card.title, type: t(`messages:refs.types.${refItem.type}`).toLocaleLowerCase() })
      if (id === conversation.id) composerRef.current?.prefill(text)
      else navigate(`/messages/${id}`, { state: { prefill: text } })
    } catch (err) {
      toastError(err)
    }
  }

  // Arriving from "Ask for access" in another conversation: the request is already written.
  const location = useLocation()
  useEffect(() => {
    const prefill = (location.state as { prefill?: string } | null)?.prefill
    if (prefill && !thread.isPending) composerRef.current?.prefill(prefill)
    // Once per arrival; the state stays on the history entry.
  }, [location.key, thread.isPending])

  const copy = (row: ThreadRow) => {
    void navigator.clipboard?.writeText(row.body).then(
      () => toast.success(t('messages:actions.copied')),
      () => toast.error(t('messages:actions.copyFailed')),
    )
  }

  const react = (row: ThreadRow, emoji: string) => {
    if (!row.id) return
    thread.toggleReaction(row.id, emoji, meId).catch((err: Error) => toastError(err))
  }

  // ── Keyboard (#31) ─────────────────────────────────────────────────────────
  const navigable = rows.filter((r) => r.id && !r.deletedAt)
  const focusedRow = navigable.find((r) => r.id === focusedId)
  const focusRow = useCallback((id: string | null) => {
    setFocusedId(id)
    if (id) requestAnimationFrame(() => rowRefs.current.get(id)?.focus({ preventScroll: false }))
  }, [])
  const step = (delta: number) => {
    const index = navigable.findIndex((r) => r.id === focusedId)
    const next = navigable[Math.min(navigable.length - 1, Math.max(0, index + delta))]
    if (next?.id) focusRow(next.id)
  }
  const leaveMessages = () => {
    setFocusedId(null)
    composerRef.current?.focus()
  }
  useHotkeys(
    [
      { keys: 'arrowup', label: t('messages:keys.previous'), onKey: (e) => (e.preventDefault(), step(-1)) },
      { keys: 'arrowdown', label: t('messages:keys.next'), onKey: (e) => (e.preventDefault(), step(1)) },
      { keys: 'r', label: t('messages:actions.reply'), onKey: (e) => (e.preventDefault(), focusedRow && startReply(focusedRow), setFocusedId(null)) },
      { keys: 'c', label: t('messages:actions.copy'), onKey: () => focusedRow && copy(focusedRow) },
      {
        keys: 'e',
        label: t('common:actions.edit'),
        onKey: (e) => {
          if (focusedRow?.id && focusedRow.authorUserId === meId && focusedRow.body) {
            e.preventDefault()
            setEditingId(focusedRow.id)
          }
        },
      },
      {
        keys: 'delete',
        label: t('common:actions.delete'),
        onKey: () => focusedRow?.id && focusedRow.authorUserId === meId && deleteMessage(focusedRow.id),
      },
    ],
    { enabled: focusedId !== null && editingId === null },
  )

  const typingIds = (typingByConversation.get(conversation.id) ?? []).filter((id) => id !== meId)
  const onlineIds = new Set(conversation.members.filter((m) => m.presence === 'online').map((m) => m.id))
  const other = conversation.kind === 'dm' ? conversation.members.find((m) => m.id !== meId) : undefined

  if (thread.isPending) {
    return (
      <div className="space-y-3 p-4" aria-busy="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-10 w-2/3" />
        ))}
      </div>
    )
  }

  if (thread.isError) {
    return (
      <div className="p-6">
        <p className="text-sm">
          {t('messages:thread.loadFailed')}{' '}
          {/* native: inline text link */}
          <button type="button" className="underline underline-offset-2" onClick={() => void thread.refetch()}>
            {t('common:actions.retry')}
          </button>
        </p>
      </div>
    )
  }

  const title = conversationTitle(conversation, meId)
  const jumpCount = thread.detached ? thread.arrivedWhileDetached : missed

  async function startCall(kind: CallKind) {
    if (startingCall) return
    if (e2e.status !== 'ready' || !e2e.engine) {
      toast.error(t('messages:calls.e2eeNotReady'))
      return
    }
    setStartingCall(true)
    try {
      const roomKey = generateCallKey()
      const clientId = crypto.randomUUID()
      const content = { body: '', attachments: [], call: { key: roomKey, kind } }
      const encrypted = await e2e.engine.encrypt(conversation.id, memberIds, content)
      const res = await api.post<{ call: { id: string }; message: ChatMessage }>(
        `/api/chat/conversations/${conversation.id}/calls`,
        { kind, clientId, encrypted },
      )
      saveCallKey(res.call.id, roomKey)
      seedPlainCache(queryClient, res.message, content)
      navigate(`/calls/${res.call.id}#k=${encodeURIComponent(roomKey)}`)
    } catch (err) {
      toastError(err)
    } finally {
      setStartingCall(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        {onBack ? (
          <Button variant="ghost" size="icon" aria-label={t('messages:thread.backToList')} className="md:hidden" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
        ) : null}
        {/* native: header strip is clickable */}
        <button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 text-left" onClick={() => setPanel('info')}>
          <ChatAvatar name={title} group={conversation.kind === 'group'} userId={other?.id} online={other?.presence === 'online'} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{title}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {other
                ? presenceLabel(other.presence, other.lastSeenAt)
                : t('messages:thread.members', { count: conversation.members.length, names: conversation.members.map((m) => m.displayName ?? m.email).join(', ') })}
            </span>
          </span>
        </button>
        <Button
          variant="ghost"
          size="icon"
          disabled={startingCall}
          aria-label={t('messages:calls.startAudio')}
          title={t('messages:calls.startAudio')}
          onClick={() => void startCall('audio')}
        >
          <Phone className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          disabled={startingCall}
          aria-label={t('messages:calls.startVideo')}
          title={t('messages:calls.startVideo')}
          onClick={() => void startCall('video')}
        >
          <Video className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" aria-label={t('messages:panel.search')} onClick={() => setPanel('search')}>
          <Search className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" aria-label={t('messages:panel.info')} onClick={() => setPanel('info')}>
          <Info className="h-4 w-4" />
        </Button>
      </div>

      {/* A dropped stream does not empty the thread: sending goes through POST anyway. */}
      {status === 'connecting' ? (
        <p className="border-b px-4 py-1 text-xs text-muted-foreground" role="status">
          {t('messages:thread.reconnecting')}
        </p>
      ) : null}

      <ChangedKeysNotice members={conversation.members} meId={meId} />

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          data-thread-scroll
          className="scroll-subtle h-full overflow-y-auto overscroll-contain px-3 pb-3"
          onClick={(e) => {
            // A click on a message (not on its buttons, links or a text selection) picks it for the keys.
            const target = e.target as HTMLElement
            if (target.closest('button, a, input, textarea, video') || document.getSelection()?.toString()) return
            const id = target.closest<HTMLElement>('[data-message-id]')?.dataset.messageId
            if (id && navigable.some((r) => r.id === id)) focusRow(id)
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocusedId(null)
          }}
          onKeyDown={(e) => {
            // Handled here, before the page's Esc that leaves the conversation.
            if (e.key === 'Escape' && focusedId) {
              e.preventDefault()
              e.stopPropagation()
              leaveMessages()
            }
          }}
        >
          <div ref={contentRef}>
            {thread.hasMore ? (
              <div className="my-3 text-center">
                <Button variant="outline" disabled={thread.isLoadingOlder} onClick={() => void loadOlder()}>
                  {thread.isLoadingOlder ? t('common:states.loading') : t('messages:thread.older')}
                </Button>
              </div>
            ) : null}

            {rows.length === 0 ? (
              <EmptyThread title={title} />
            ) : (
              // One section per day: its sticky chip is pushed out by the next day's, instead of
              // all of them piling up at the top.
              groupByDay(rows).map((day) => (
                <section key={day.key}>
                  <DaySeparator iso={day.rows[0]!.row.createdAt} onJump={(date) => void jump({ date })} />
                  {day.rows.map(({ row, index }) => {
                    const previous = rows[index - 1]
                    const newDay = !previous || dayKey(previous.createdAt) !== dayKey(row.createdAt)
                    // clientId, not id: the optimistic bubble and the saved one are the same
                    // element, so sending does not remount it (that read as a flicker).
                    return (
                      <Fragment key={row.clientId}>
                        {newLine?.index === index ? <NewMessagesLine count={newLine.count} /> : null}
                        <MessageBubble
                          ref={(el) => {
                            if (row.id && el) rowRefs.current.set(row.id, el)
                            else if (row.id) rowRefs.current.delete(row.id)
                          }}
                          message={row}
                          own={row.authorUserId === meId}
                          meId={meId}
                          startsSeries={newDay || !sameSeries(previous, row)}
                          showAuthor={conversation.kind === 'group'}
                          authorOnline={onlineIds.has(row.authorUserId)}
                          receipt={row.authorUserId === meId && !row.pending ? receiptState(row.createdAt, thread.receipts) : null}
                          editing={editingId !== null && editingId === row.id}
                          focused={focusedId !== null && focusedId === row.id}
                          highlighted={highlightId !== null && highlightId === row.id}
                          nameOf={memberName}
                          mentionTargets={mentionTargets}
                          actions={{
                            onReply: () => startReply(row),
                            onReact: (emoji) => react(row, emoji),
                            onCopy: () => copy(row),
                            onForward: () => setForwarding(row),
                            onCreateTask: canCreateTask ? () => setTaskFor(row) : undefined,
                            onEditStart: () => row.id && setEditingId(row.id),
                            onInfo: () => setInfoFor(row.createdAt),
                            onEditSave: (body) => {
                              setEditingId(null)
                              if (row.id) thread.edit(row.id, body).catch((err: Error) => toastError(err))
                            },
                            onEditCancel: () => setEditingId(null),
                            onDelete: () => row.id && deleteMessage(row.id),
                            onRetry: () => void thread.retry(row.clientId),
                            onDiscard: () => thread.discard(row.clientId),
                            onOpenMedia: setViewing,
                            onJumpToQuote: (messageId) => void jump({ messageId }),
                            onRequestAccess: (refItem) => void requestAccess(row, refItem),
                          }}
                        />
                      </Fragment>
                    )
                  })}
                </section>
              ))
            )}

            {thread.hasNewer ? (
              <div className="my-3 text-center">
                <Button variant="outline" disabled={thread.isLoadingNewer} onClick={() => void thread.loadNewer()}>
                  {thread.isLoadingNewer ? t('common:states.loading') : t('messages:thread.newer')}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
        {farFromEnd || thread.detached ? <JumpToBottom count={jumpCount} onClick={goToLatest} /> : null}
      </div>

      {/* Reserved line: "typing…" never moves the thread or the composer (#28). */}
      <p className="h-5 truncate px-4 text-xs leading-5 text-muted-foreground" aria-live="polite">
        {typingIds.length > 0 ? t('messages:typing.named', { names: typingIds.map(memberName).join(', '), count: typingIds.length }) : ''}
      </p>

      <Composer
        ref={composerRef}
        conversationId={conversation.id}
        draftKey={`${meId}:${conversation.id}`}
        drafts={drafts}
        mentionable={conversation.kind === 'group' ? mentionTargets.filter((target) => target.id !== meId) : undefined}
        replyTo={replyTo}
        onCancelReply={() => setReplyTo(null)}
        onArrowUpEmpty={() => {
          const last = navigable.at(-1)
          if (last?.id) focusRow(last.id)
        }}
        onSend={(input) => {
          setReplyTo(null)
          void thread.send({ ...input, replyTo })
        }}
      />

      {infoFor ? (
        <MessageInfoDialog createdAt={infoFor} members={conversation.members} receipts={thread.receipts} meId={meId} onClose={() => setInfoFor(null)} />
      ) : null}
      {forwarding ? <ForwardDialog message={forwarding} meId={meId} onClose={() => setForwarding(null)} /> : null}
      <CreateTaskFromMessageDialog message={taskFor} onClose={() => setTaskFor(null)} />
      {viewing ? <AttachmentViewer attachment={viewing} onClose={() => setViewing(null)} /> : null}

      <ConversationPanel
        conversation={conversation}
        meId={meId}
        panel={panel === 'info' || panel === 'search' ? panel : null}
        onPanelChange={(next) => setPanel(next ?? '')}
        onJump={(messageId) => void jump({ messageId })}
        onOpenMedia={setViewing}
        onMutedChange={() => void queryClient.invalidateQueries({ queryKey: ['chat', 'conversations'] })}
      />
    </div>
  )
}

function EmptyThread({ title }: { title: string }) {
  return (
    <div className="flex flex-col items-center gap-2 py-12 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-muted text-xl font-medium text-muted-foreground" aria-hidden="true">
        {title.slice(0, 1).toUpperCase()}
      </span>
      <p className="text-base font-medium">{title}</p>
      <p className="text-sm text-muted-foreground">{t('messages:thread.empty')}</p>
    </div>
  )
}

/** WhatsApp's rule: in a group, the second tick and the blue only once every member got there. */
function receiptState(createdAt: string, receipts: ChatReceipt[]): ReceiptState {
  if (receipts.length === 0) return 'sent'
  const sentAt = Date.parse(createdAt)
  const reached = (iso: string | null) => iso !== null && Date.parse(iso) >= sentAt
  if (receipts.every((r) => reached(r.readUpTo))) return 'seen'
  if (receipts.every((r) => reached(r.readUpTo) || reached(r.deliveredUpTo))) return 'delivered'
  return 'sent'
}

function groupByDay(rows: ThreadRow[]): { key: string; rows: { row: ThreadRow; index: number }[] }[] {
  const days: { key: string; rows: { row: ThreadRow; index: number }[] }[] = []
  rows.forEach((row, index) => {
    const key = dayKey(row.createdAt)
    const last = days.at(-1)
    if (last?.key === key) last.rows.push({ row, index })
    else days.push({ key, rows: [{ row, index }] })
  })
  return days
}

function sameSeries(previous: ThreadRow | undefined, current: ThreadRow): boolean {
  if (!previous || previous.authorUserId !== current.authorUserId) return false
  return new Date(current.createdAt).getTime() - new Date(previous.createdAt).getTime() < SERIES_WINDOW_MS
}

/** The full-size viewer; an encrypted file opens once this device has decrypted it. */
function AttachmentViewer({ attachment, onClose }: { attachment: ResolvedAttachment; onClose: () => void }) {
  const url = useAttachmentUrl(attachment, 'original')
  if (!url) return null
  return (
    <FileViewer
      files={[{ id: attachment.id, name: attachment.filename, url, mimeType: attachment.contentType }]}
      index={0}
      onIndexChange={() => {}}
      onClose={onClose}
      onDownload={(file) => {
        const saving = attachment.key ? saveDecrypted(attachment.key) : api.download(`${file.url}?download=1`, file.name)
        void saving.catch((err: Error) => toastError(err))
      }}
    />
  )
}
