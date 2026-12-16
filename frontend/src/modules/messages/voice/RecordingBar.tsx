import { Trash2 } from 'lucide-react'
import { formatDuration } from '@/shared/lib/format'
import { t } from '@/shared/lib/i18n'
import { MAX_VOICE_SECONDS } from './gesture'
import type { VoicePhase } from './useVoiceNote'

/** Replaces the text field while a voice note is recorded: timer, and the hint or the discard button. */
export function RecordingBar({ phase, seconds, onCancel }: { phase: Exclude<VoicePhase, 'idle'>; seconds: number; onCancel: () => void }) {
  return (
    <div className="flex min-h-9 min-w-0 flex-1 items-center gap-3 px-2" role="group" aria-label={t('messages:voice.recording')}>
      {phase === 'locked' ? (
        // native: discard the recording
        <button
          type="button"
          onClick={onCancel}
          aria-label={t('messages:voice.discard')}
          className="rounded-full p-1.5 text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
      <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-destructive" aria-hidden="true" />
      <span role="timer" className="text-sm tnum">
        {formatDuration(seconds)} <span className="text-muted-foreground">/ {formatDuration(MAX_VOICE_SECONDS)}</span>
      </span>
      <span className="min-w-0 truncate text-xs text-muted-foreground">
        {phase === 'locked' ? t('messages:voice.lockedHint') : t('messages:voice.holdHint')}
      </span>
    </div>
  )
}
