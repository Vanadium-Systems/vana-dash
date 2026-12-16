import { cn } from '@/shared/lib/utils'
import { t } from '@/shared/lib/i18n'
import { ChatAvatar } from './ChatAvatar'
import type { MentionTarget } from './mentions'

export const MENTION_LISTBOX_ID = 'mention-autocomplete'
export const mentionOptionId = (index: number) => `${MENTION_LISTBOX_ID}-${index}`

/** The `@name` suggestions above the field. Keys are handled by the Composer, which owns the textarea. */
export function MentionAutocomplete({
  entries,
  activeIndex,
  onPick,
}: {
  entries: MentionTarget[]
  activeIndex: number
  onPick: (entry: MentionTarget) => void
}) {
  return (
    <ul
      id={MENTION_LISTBOX_ID}
      role="listbox"
      aria-label={t('messages:mentions.suggestions')}
      className="absolute inset-x-3 bottom-full mb-1 max-h-72 overflow-y-auto rounded-md border bg-popover p-1 shadow-md md:right-auto md:w-72"
    >
      {entries.map((entry, index) => (
        <li
          key={entry.id}
          id={mentionOptionId(index)}
          role="option"
          aria-selected={index === activeIndex}
          // The textarea keeps focus: a mousedown here would blur it before the click lands.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(entry)}
          className={cn('flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm', index === activeIndex && 'bg-accent')}
        >
          <ChatAvatar size="sm" userId={entry.id} name={entry.name} />
          <span className="min-w-0 truncate">{entry.name}</span>
        </li>
      ))}
    </ul>
  )
}
