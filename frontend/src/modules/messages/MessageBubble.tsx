import { Check, CheckCheck, ChevronDown, Clock, Copy, Forward, Info, ListPlus, Loader2, Paperclip, Pencil, Play, Reply, RotateCw, Trash2 } from 'lucide-react'
import { forwardRef, useRef, useState, type ReactNode } from 'react'
import { RefCard } from '@/shared/components/entity-cards/RefCard'
import { FileTypeIcon } from '@/shared/components/FileTypeIcon'
import { Button } from '@/shared/components/ui/button'
import { ContextMenu, useContextMenu } from '@/shared/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, MenuShortcut } from '@/shared/components/ui/dropdown-menu'
import { BottomSheet } from '@/shared/components/ui/responsive-menu'
import { StatePill } from '@/shared/components/ui/state-pill'
import { Textarea } from '@/shared/components/ui/textarea'
import { useSwipeRow } from '@/shared/hooks/use-swipe-row'
import { api } from '@/shared/lib/api'
import { companyTimeZone, formatDateTime, intlTag } from '@/shared/lib/format'
import { haptic } from '@/shared/lib/haptics'
import { t } from '@/shared/lib/i18n'
import { linkify } from '@/shared/lib/linkify'
import type { ChatEncrypted, ChatMessageRef, ChatReaction, ChatReplyPreview } from '@/shared/lib/types'
import { cn, formatBytes } from '@/shared/lib/utils'
import { ChatAvatar, personColor } from './ChatAvatar'
import { useDecrypted, type Decrypted, type ResolvedAttachment } from './crypto/E2EProvider'
import { saveDecrypted } from './crypto/files'
import { useAttachmentUrl } from './crypto/useAttachmentUrl'
import { isEmojiOnly } from './emoji/emoji-only'
import { splitMentions, type MentionTarget } from './mentions'
import { VoicePlayer } from './voice/VoicePlayer'
import { toastError } from '@/shared/lib/errors'

// One message. Yours on the right in the tinted bubble, the others' on the left; in a group, the
// first bubble of a series has the author's avatar and name in their colour. Actions come from
// three places with the same items: the arrow in the bubble's corner on hover or focus (desktop,
// as in WhatsApp: nothing floats over the thread), right click (with the key beside each item) and
// a long press that opens a bottom sheet (phone). Swiping a bubble to the right replies to it.

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const
const LONG_PRESS_MS = 500
// A long URL breaks anywhere instead of widening the bubble.
const LINK_CLASS = 'break-all underline underline-offset-2 hover:no-underline'
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/3gpp']

export type ReceiptState = 'sent' | 'delivered' | 'seen'

/** A message of the thread: from the server, or the optimistic one being sent. */
export interface ThreadRow {
  id?: string
  clientId: string
  conversationId: string
  authorUserId: string
  authorName: string
  /** Already decrypted (useDecryptedRows); empty while `e2e` is not 'ready'. */
  body: string
  encrypted?: ChatEncrypted | null
  e2e?: Decrypted['state'] | null
  attachments: ResolvedAttachment[]
  replyTo: ChatReplyPreview | null
  reactions: ChatReaction[]
  refs: ChatMessageRef[]
  callKey?: string
  /** userIds @mentioned in the text, and whether it was forwarded from another conversation. */
  mentions?: string[]
  forwarded?: boolean
  createdAt: string
  editedAt: string | null
  deletedAt: string | null
  pending: 'sending' | 'failed' | null
  error: string | null
}

export interface BubbleActions {
  onReply: () => void
  onReact: (emoji: string) => void
  onCopy: () => void
  onForward: () => void
  onCreateTask?: () => void
  onEditStart: () => void
  onEditSave: (body: string) => void
  onEditCancel: () => void
  onDelete: () => void
  /** Own messages: who has seen it and when (FE-M7). */
  onInfo: () => void
  onRetry: () => void
  onDiscard: () => void
  onOpenMedia: (attachment: ResolvedAttachment) => void
  onJumpToQuote: (messageId: string) => void
  onRequestAccess: (refItem: ChatMessageRef) => void
}

export const MessageBubble = forwardRef<
  HTMLDivElement,
  {
    message: ThreadRow
    own: boolean
    meId: string
    startsSeries: boolean
    showAuthor: boolean
    authorOnline?: boolean
    receipt: ReceiptState | null
    editing: boolean
    focused: boolean
    highlighted: boolean
    nameOf: (userId: string) => string
    /** Members as their name is typed after "@"; with `message.mentions`, what shows as a mention. */
    mentionTargets?: MentionTarget[]
    actions: BubbleActions
  }
>(function MessageBubble({ message, own, meId, startsSeries, showAuthor, authorOnline, receipt, editing, focused, highlighted, nameOf, mentionTargets, actions }, ref) {
  const [sheetOpen, setSheetOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const contextMenu = useContextMenu()
  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null)
  const canAct = Boolean(message.id) && !message.pending && !editing && !message.deletedAt
  const swipe = useSwipeRow({ onSwipeRight: canAct ? actions.onReply : undefined, threshold: 64 })

  if (message.deletedAt) {
    return (
      <div ref={ref} data-message-id={message.id} className={cn('msg-row px-1 py-1', own && 'text-right')}>
        <p className="text-xs italic text-muted-foreground">{t('messages:thread.deleted')}</p>
      </div>
    )
  }

  const cancelLongPress = () => {
    if (longPress.current) clearTimeout(longPress.current)
    longPress.current = null
  }
  const startLongPress = () => {
    cancelLongPress()
    longPress.current = setTimeout(() => {
      void haptic('tap')
      setSheetOpen(true)
    }, LONG_PRESS_MS)
  }

  // The archive copies arrive as attachments too; their card already shows them.
  const cardFiles = new Set(message.refs.map((r) => r.card.attachmentId).filter(Boolean))
  const attachments = message.attachments.filter((a) => !cardFiles.has(a.id))
  const images = attachments.filter((a) => IMAGE_TYPES.includes(a.contentType))
  const emojiOnly = !message.replyTo && attachments.length === 0 && message.refs.length === 0 && isEmojiOnly(message.body)
  const photoOnly = !message.body && images.length === 1 && attachments.length === 1 && message.refs.length === 0 && !message.replyTo
  // The arrow then sits in the photo's corner, over a shade, not on a patch of the bubble's colour.
  const startsWithImage = !message.replyTo && attachments[0] !== undefined && IMAGE_TYPES.includes(attachments[0].contentType)

  const mentionsMe = !own && Boolean(message.mentions?.includes(meId))
  const canForward = Boolean(message.body) || attachments.length > 0
  const canCreateTask = Boolean(actions.onCreateTask) && Boolean(message.body) && (!message.e2e || message.e2e === 'ready')

  const menuItems = (
    <>
      <DropdownMenuItem onClick={actions.onReply}>
        <Reply className="h-4 w-4" aria-hidden="true" />
        {t('messages:actions.reply')}
        <MenuShortcut>R</MenuShortcut>
      </DropdownMenuItem>
      {message.body ? (
        <DropdownMenuItem onClick={actions.onCopy}>
          <Copy className="h-4 w-4" aria-hidden="true" />
          {t('messages:actions.copy')}
          <MenuShortcut>C</MenuShortcut>
        </DropdownMenuItem>
      ) : null}
      {canForward ? (
        <DropdownMenuItem onClick={actions.onForward}>
          <Forward className="h-4 w-4" aria-hidden="true" />
          {t('messages:actions.forward')}
        </DropdownMenuItem>
      ) : null}
      {canCreateTask ? (
        <DropdownMenuItem onClick={() => actions.onCreateTask?.()}>
          <ListPlus className="h-4 w-4" aria-hidden="true" />
          {t('messages:actions.createTask')}
        </DropdownMenuItem>
      ) : null}
      {own ? (
        <>
          <DropdownMenuItem onClick={actions.onEditStart} disabled={!message.body}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
            {t('common:actions.edit')}
            <MenuShortcut>E</MenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={actions.onInfo} disabled={Boolean(message.pending)}>
            <Info className="h-4 w-4" aria-hidden="true" />
            {t('messages:info.open')}
          </DropdownMenuItem>
          <DropdownMenuItem destructive onClick={actions.onDelete}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            {t('common:actions.delete')}
            <MenuShortcut>{t('common:keys.delete')}</MenuShortcut>
          </DropdownMenuItem>
        </>
      ) : null}
    </>
  )

  // Desktop only (CSS): shown on hover, on focus and while its menu is open. The wrapper is
  // absolute because DropdownMenu renders an inline-block: in the flow it added an empty line to
  // every bubble.
  const actionsMenu = (
    <div className={cn('msg-actions absolute z-10', startsWithImage ? 'right-0 top-0' : 'right-1 top-1', menuOpen && 'msg-actions-open')}>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger
          className={cn(
            'flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            startsWithImage
              ? 'rounded-tr-md bg-gradient-to-bl from-black/50 via-black/20 to-transparent pb-3 pl-5 pr-1 pt-1 text-white/90 hover:text-white'
              : emojiOnly
                ? 'rounded-full border bg-popover p-0.5 text-muted-foreground hover:text-foreground'
                : // Fades into the bubble, so the end of the first line does not look cut off.
                  cn(
                    'rounded-tr-lg bg-gradient-to-l via-60% to-transparent pb-1 pl-4 pr-0.5 text-muted-foreground hover:text-foreground',
                    own ? 'from-bubble-own via-bubble-own' : 'from-bubble-other via-bubble-other',
                  ),
          )}
        >
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only">{t('messages:thread.messageActions')}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align={own ? 'end' : 'start'}>
          <ReactionRow
            onPick={(emoji) => {
              setMenuOpen(false)
              actions.onReact(emoji)
            }}
            className="px-1 pb-1"
          />
          {menuItems}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )

  const meta = (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap text-xs',
        // Over a photo: a dark chip that reads on any picture, ticks included (the blue stays blue).
        photoOnly
          ? 'rounded-full bg-black/55 px-1.5 py-0.5 leading-none text-white/90 [&_.text-muted-foreground]:text-white/90'
          : 'ml-2 translate-y-1 text-muted-foreground [float:right]',
      )}
    >
      {message.editedAt ? <span>{t('messages:thread.edited')}</span> : null}
      <time className="tnum" dateTime={message.createdAt} title={formatDateTime(message.createdAt)}>
        {clock(message.createdAt)}
      </time>
      {message.pending === 'sending' ? (
        <span title={t('common:states.sending')} className="inline-flex">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sr-only">{t('common:states.sending')}</span>
        </span>
      ) : null}
      {receipt ? <Ticks state={receipt} /> : null}
    </span>
  )

  return (
    <div
      ref={ref}
      data-message-id={message.id}
      tabIndex={-1}
      className={cn(
        'msg-row group relative flex px-1 focus:outline-none',
        own ? 'justify-end' : 'justify-start',
        startsSeries ? 'pt-2' : 'pt-0.5',
        highlighted && 'msg-highlight',
      )}
    >
      {/* Revealed behind the bubble while swiping right. */}
      {swipe.offset > 0 ? (
        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true">
          <Reply className="h-4 w-4" />
        </span>
      ) : null}
      {showAuthor && !own ? (
        // The column stays for the whole series, so its bubbles line up under the first one.
        <div className="mr-1.5 w-7 shrink-0 self-start">
          {startsSeries ? <ChatAvatar size="sm" userId={message.authorUserId} name={message.authorName} online={authorOnline} /> : null}
        </div>
      ) : null}
      <div
        className={cn(
          'relative flex min-w-0 max-w-[85%] flex-col md:max-w-[65%]',
          own ? 'items-end' : 'items-start',
          canAct && '[@media(pointer:coarse)]:select-none',
        )}
        style={swipe.style}
        {...(canAct ? swipe.handlers : {})}
        onContextMenu={canAct ? contextMenu.onContextMenu : undefined}
        onTouchStart={canAct ? startLongPress : undefined}
        onTouchEnd={cancelLongPress}
        onTouchMove={cancelLongPress}
      >
        {startsSeries && showAuthor && !own ? (
          <span className="mb-0.5 px-1 text-xs font-medium" style={{ color: personColor(message.authorUserId) }}>
            {message.authorName}
          </span>
        ) : null}

        {editing ? (
          <EditForm initial={message.body} onSave={actions.onEditSave} onCancel={actions.onEditCancel} />
        ) : (
          <div
            className={cn(
              'relative min-w-0 max-w-full',
              emojiOnly ? 'px-1' : 'rounded-lg',
              !emojiOnly && (own ? 'bg-bubble-own' : 'bg-bubble-other'),
              !emojiOnly && !photoOnly && 'px-2.5 py-1.5',
              photoOnly && 'p-1',
              !emojiOnly && startsSeries && (own ? 'rounded-tr-sm' : 'rounded-tl-sm'),
              focused && 'ring-2 ring-ring',
              mentionsMe && !focused && 'ring-1 ring-primary/50',
            )}
          >
            {message.forwarded ? (
              <p className="mb-0.5 flex items-center gap-1 text-xs italic text-muted-foreground">
                <Forward className="h-3 w-3" aria-hidden="true" />
                {t('messages:thread.forwarded')}
              </p>
            ) : null}
            {mentionsMe ? <p className="mb-0.5 text-xs font-medium text-primary">{t('messages:mentions.you')}</p> : null}
            {message.replyTo ? (
              <QuoteBlock reply={message.replyTo} conversationId={message.conversationId} onJump={actions.onJumpToQuote} />
            ) : null}

            {attachments.length > 0 ? (
              <ul className={cn('flex flex-col gap-1', (message.body || message.refs.length > 0) && 'mb-1')}>
                {attachments.map((attachment, index) => (
                  <AttachmentItem
                    key={attachment.id}
                    corner={index === 0 && canAct && startsWithImage ? actionsMenu : null}
                    attachment={attachment}
                    fill={photoOnly}
                    uploading={message.pending === 'sending'}
                    onOpen={() => actions.onOpenMedia(attachment)}
                  />
                ))}
              </ul>
            ) : null}

            {message.refs.length > 0 ? (
              <div className={cn('flex flex-col gap-1', message.body && 'mb-1')}>
                {message.refs.map((refItem) => (
                  <RefCard
                    key={refItem.id}
                    refItem={refItem}
                    callKey={message.callKey}
                    onRequestAccess={own ? undefined : actions.onRequestAccess}
                    onOpenFile={(attachmentId) => {
                      const file = message.attachments.find((a) => a.id === attachmentId)
                      if (file) actions.onOpenMedia(file)
                    }}
                  />
                ))}
              </div>
            ) : null}

            {message.e2e && message.e2e !== 'ready' ? <Undecrypted state={message.e2e} /> : null}
            {message.body ? (
              <div className={cn('whitespace-pre-wrap break-words', emojiOnly ? 'text-4xl leading-tight' : 'text-sm')}>
                {emojiOnly ? message.body : renderBody(message.body, message.mentions, mentionTargets, meId)}
                {emojiOnly ? null : meta}
              </div>
            ) : null}
            {!message.body || emojiOnly ? (
              <div className={cn('flex justify-end', photoOnly && 'absolute bottom-2 right-2')}>{meta}</div>
            ) : null}

            {canAct && !startsWithImage ? actionsMenu : null}
          </div>
        )}

        {message.reactions.length > 0 ? (
          <ReactionPills reactions={message.reactions} meId={meId} nameOf={nameOf} onToggle={actions.onReact} align={own ? 'end' : 'start'} />
        ) : null}

        {message.pending === 'failed' ? (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <StatePill tone="warning">{t('messages:thread.notSent')}</StatePill>
            {/* native: inline text link */}
            <button type="button" className="flex items-center gap-1 underline underline-offset-2" onClick={actions.onRetry}>
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              {t('common:actions.tryAgainShort')}
            </button>
            {/* native: inline text link */}
            <button type="button" className="underline underline-offset-2" onClick={actions.onDiscard}>
              {t('common:actions.discard')}
            </button>
          </div>
        ) : null}

      </div>

      <ContextMenu state={contextMenu}>
        <ReactionRow onPick={actions.onReact} className="px-1 pb-1" />
        {menuItems}
      </ContextMenu>

      <BottomSheet open={sheetOpen} onClose={() => setSheetOpen(false)} title={t('messages:thread.messageActions')} role="menu">
        <ReactionRow
          onPick={(emoji) => {
            setSheetOpen(false)
            actions.onReact(emoji)
          }}
          className="justify-around px-2 pb-2"
          large
        />
        <SheetItem icon={Reply} label={t('messages:actions.reply')} onClick={() => (setSheetOpen(false), actions.onReply())} />
        {message.body ? <SheetItem icon={Copy} label={t('messages:actions.copy')} onClick={() => (setSheetOpen(false), actions.onCopy())} /> : null}
        {canForward ? <SheetItem icon={Forward} label={t('messages:actions.forward')} onClick={() => (setSheetOpen(false), actions.onForward())} /> : null}
        {canCreateTask ? (
          <SheetItem icon={ListPlus} label={t('messages:actions.createTask')} onClick={() => (setSheetOpen(false), actions.onCreateTask?.())} />
        ) : null}
        {own && message.body ? <SheetItem icon={Pencil} label={t('common:actions.edit')} onClick={() => (setSheetOpen(false), actions.onEditStart())} /> : null}
        {own && !message.pending ? <SheetItem icon={Info} label={t('messages:info.open')} onClick={() => (setSheetOpen(false), actions.onInfo())} /> : null}
        {own ? <SheetItem icon={Trash2} label={t('common:actions.delete')} destructive onClick={() => (setSheetOpen(false), actions.onDelete())} /> : null}
      </BottomSheet>
    </div>
  )
})

/** The text with links, and the people it mentions marked (yours stronger, so it is not only a colour). */
function renderBody(body: string, mentions: string[] | undefined, targets: MentionTarget[] | undefined, meId: string): ReactNode {
  const mentioned = (targets ?? []).filter((target) => mentions?.includes(target.id))
  if (mentioned.length === 0) return linkify(body, LINK_CLASS)
  return splitMentions(body, mentioned).map((part, index) =>
    part.userId ? (
      <span key={index} className={cn('rounded-sm px-0.5 font-medium text-primary', part.userId === meId && 'bg-primary/15')}>
        {part.text}
      </span>
    ) : (
      <span key={index}>{linkify(part.text, LINK_CLASS)}</span>
    ),
  )
}

function SheetItem({ icon: Icon, label, onClick, destructive }: { icon: typeof Reply; label: string; onClick: () => void; destructive?: boolean }) {
  return (
    // native: message bubble action
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn('flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-left text-base hover:bg-accent', destructive && 'text-destructive')}
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
      {label}
    </button>
  )
}

function ReactionRow({ onPick, className, large }: { onPick: (emoji: string) => void; className?: string; large?: boolean }) {
  return (
    <div className={cn('flex items-center gap-1', className)} role="group" aria-label={t('messages:actions.react')}>
      {QUICK_REACTIONS.map((emoji) => (
        // native: emoji reaction
        <button
          key={emoji}
          type="button"
          className={cn(
            'rounded-full hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            large ? 'h-12 w-12 text-2xl' : 'h-8 w-8 text-lg',
          )}
          aria-label={t('messages:actions.reactWith', { emoji })}
          onClick={() => onPick(emoji)}
        >
          {emoji}
        </button>
      ))}
    </div>
  )
}

function ReactionPills({
  reactions,
  meId,
  nameOf,
  onToggle,
  align,
}: {
  reactions: ChatReaction[]
  meId: string
  nameOf: (userId: string) => string
  onToggle: (emoji: string) => void
  align: 'start' | 'end'
}) {
  return (
    <ul className={cn('mt-0.5 flex flex-wrap gap-1', align === 'end' ? 'justify-end' : 'justify-start')} aria-label={t('messages:actions.reactions')}>
      {reactions.map((reaction) => {
        const mine = reaction.userIds.includes(meId)
        const names = reaction.userIds.map(nameOf).join(', ')
        return (
          <li key={reaction.emoji} className="reaction-pill">
            {/* native: emoji reaction */}
            <button
              type="button"
              onClick={() => onToggle(reaction.emoji)}
              title={names}
              aria-pressed={mine}
              aria-label={t('messages:actions.reactionSummary', { emoji: reaction.emoji, count: reaction.userIds.length, names })}
              className={cn(
                'flex h-6 items-center gap-1 rounded-full px-1.5 text-xs tnum focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                mine ? 'bg-primary/10 ring-1 ring-ring' : 'bg-muted hover:bg-accent',
              )}
            >
              <span className="text-sm leading-none">{reaction.emoji}</span>
              {reaction.userIds.length}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** Why a bubble has no text: still decrypting, the key has not reached this device, or refused. */
function Undecrypted({ state }: { state: Decrypted['state'] }) {
  const label =
    state === 'pending'
      ? t('messages:e2e.decrypting')
      : state === 'missing-key'
        ? t('messages:e2e.waitingKey')
        : t('messages:e2e.invalid')
  return <p className="text-sm italic text-muted-foreground">{label}</p>
}

function QuoteBlock({
  reply,
  conversationId,
  onJump,
}: {
  reply: ChatReplyPreview
  conversationId: string
  onJump: (messageId: string) => void
}) {
  const decrypted = useDecrypted({ ...reply, conversationId, authorUserId: reply.authorUserId })
  const body = decrypted.state === 'ready' ? decrypted.content.body.slice(0, 200) : ''
  return (
    // native: message bubble quote, whole block is clickable
    <button
      type="button"
      onClick={() => onJump(reply.id)}
      className="mb-1 block w-full min-w-0 rounded-md bg-background/60 px-2 py-1 text-left hover:bg-background/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={t('messages:reply.jump', { name: reply.authorName })}
    >
      <span className="block truncate text-xs font-medium">{reply.authorName}</span>
      <span className="line-clamp-2 text-xs text-muted-foreground">
        {reply.deleted ? (
          <em>{t('messages:thread.deleted')}</em>
        ) : body ? (
          body
        ) : decrypted.state !== 'ready' ? (
          <em>{decrypted.state === 'pending' ? t('messages:e2e.decrypting') : t('messages:e2e.cannotDecrypt')}</em>
        ) : reply.hasAttachment ? (
          <span className="inline-flex items-center gap-1">
            <Paperclip className="h-3 w-3" aria-hidden="true" />
            {t('messages:reply.attachment')}
          </span>
        ) : null}
      </span>
    </button>
  )
}

function EditForm({ initial, onSave, onCancel }: { initial: string; onSave: (body: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(initial)
  return (
    <form
      className="mt-1 w-80 max-w-full space-y-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (draft.trim()) onSave(draft)
      }}
    >
      <Textarea
        value={draft}
        autoFocus
        rows={2}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            onCancel()
          } else if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            if (draft.trim()) onSave(draft)
          }
        }}
        aria-label={t('messages:thread.editMessage')}
      />
      <div className="flex gap-2">
        <Button type="submit" disabled={!draft.trim()}>
          {t('common:actions.save')}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('common:actions.discard')}
        </Button>
      </div>
    </form>
  )
}

function AttachmentItem({
  attachment,
  fill,
  uploading,
  onOpen,
  corner,
}: {
  attachment: ResolvedAttachment
  fill: boolean
  uploading: boolean
  onOpen: () => void
  /** The message's arrow, over the photo's corner: `w-fit` keeps the item as wide as the photo. */
  corner: ReactNode
}) {
  const href = `/api/chat/attachments/${attachment.id}`
  const isImage = IMAGE_TYPES.includes(attachment.contentType)
  const isVideo = VIDEO_TYPES.includes(attachment.contentType)
  const thumbUrl = useAttachmentUrl(attachment, 'thumb', isImage)
  if (attachment.contentType.startsWith('audio/')) return <VoicePlayer attachment={attachment} />
  if (isImage) {
    const box = attachment.key?.width && attachment.key.height ? { aspectRatio: `${attachment.key.width} / ${attachment.key.height}` } : undefined
    return (
      <li className="relative w-fit max-w-full">
        {/* native: thumbnail tile */}
        <button type="button" onClick={onOpen} className="block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {/* The thumbnail, not the original: a phone photo is megabytes. An encrypted one keeps
              its proportions from the message while it decrypts, so the thread does not jump. */}
          {thumbUrl ? (
            <img
              src={thumbUrl}
              alt={attachment.filename}
              loading="lazy"
              style={box}
              className={cn('max-h-80 rounded-md object-cover', fill ? 'w-[min(320px,100%)]' : 'max-w-[min(280px,100%)]')}
            />
          ) : (
            <span
              role="img"
              aria-label={attachment.filename}
              style={box ?? { aspectRatio: '4 / 3' }}
              className={cn('block max-h-80 animate-pulse rounded-md bg-muted', fill ? 'w-[min(320px,100%)]' : 'w-[min(280px,100%)]')}
            />
          )}
        </button>
        {uploading ? <Spinner /> : null}
        {corner}
      </li>
    )
  }
  if (isVideo) {
    return (
      <li className="relative">
        {/* native: thumbnail tile */}
        <button
          type="button"
          onClick={onOpen}
          className="relative block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={t('messages:thread.play', { filename: attachment.filename })}
        >
          {/* `#t=0.1` + metadata only: the first frame as the thumbnail, without pulling the video.
              An encrypted video has to be downloaded whole to show anything: it loads on open. */}
          {attachment.encrypted ? (
            <span className="block h-40 w-[min(280px,100%)] rounded-md bg-black" />
          ) : (
            <video src={`${href}#t=0.1`} preload="metadata" muted playsInline className="max-h-72 max-w-[min(280px,100%)] rounded-md bg-black" />
          )}
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/60 text-white">
              <Play className="h-5 w-5" aria-hidden="true" />
            </span>
          </span>
        </button>
        {uploading ? <Spinner /> : null}
      </li>
    )
  }
  return (
    <li>
      {/* native: list row */}
      <button
        type="button"
        onClick={() => {
          const saving = attachment.key ? saveDecrypted(attachment.key) : api.download(`${href}?download=1`, attachment.filename)
          void saving.catch((err: Error) => toastError(err))
        }}
        className="flex w-64 max-w-full items-center gap-2.5 rounded-md bg-background/50 p-1.5 pr-2.5 text-left hover:bg-background/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <FileTypeIcon filename={attachment.filename} contentType={attachment.contentType} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{attachment.filename}</span>
          <span className="block text-xs uppercase text-muted-foreground tnum">
            {formatBytes(attachment.sizeBytes)} · {attachment.filename.split('.').pop()}
          </span>
        </span>
      </button>
    </li>
  )
}

function Spinner() {
  return (
    <span className="absolute inset-0 flex items-center justify-center rounded-md bg-black/30" role="status">
      <Loader2 className="h-6 w-6 animate-spin text-white" aria-hidden="true" />
      <span className="sr-only">{t('messages:composer.uploading')}</span>
    </span>
  )
}

function Ticks({ state }: { state: ReceiptState }) {
  const label = t(`messages:thread.receipt.${state}`)
  const Icon = state === 'sent' ? Check : CheckCheck
  return (
    <span title={label} className={cn('inline-flex', state === 'seen' ? 'text-tick-seen' : 'text-muted-foreground')}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  )
}

export function clock(iso: string): string {
  return new Intl.DateTimeFormat(intlTag(), { hour: '2-digit', minute: '2-digit', timeZone: companyTimeZone() }).format(new Date(iso))
}
