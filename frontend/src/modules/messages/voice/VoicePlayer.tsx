import { Loader2, Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { formatDuration, formatNumber } from '@/shared/lib/format'
import { t } from '@/shared/lib/i18n'
import type { ResolvedAttachment } from '../crypto/E2EProvider'
import { useAttachmentUrl } from '../crypto/useAttachmentUrl'
import { nextRate } from './gesture'

// Only one note plays at a time: starting another pauses the one before.
let playing: HTMLAudioElement | null = null

/** The length is stored next to the key inside the encrypted message (MediaRecorder's WebM reports Infinity). */
export function voiceDuration(attachment: ResolvedAttachment): number | null {
  const seconds = (attachment.key as { durationSec?: number } | undefined)?.durationSec
  return typeof seconds === 'number' && seconds > 0 ? seconds : null
}

export function VoicePlayer({ attachment }: { attachment: ResolvedAttachment }) {
  const url = useAttachmentUrl(attachment, 'original')
  const audio = useRef<HTMLAudioElement>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [metaDuration, setMetaDuration] = useState<number | null>(null)
  const [rate, setRate] = useState(1)
  const total = voiceDuration(attachment) ?? metaDuration ?? 0

  useEffect(() => {
    const el = audio.current
    return () => {
      el?.pause()
      if (playing === el) playing = null
    }
  }, [])

  const toggle = () => {
    const el = audio.current
    if (!el || !url) return
    if (el.paused) {
      if (playing && playing !== el) playing.pause()
      playing = el
      el.playbackRate = rate
      void el.play().catch(() => setIsPlaying(false))
    } else el.pause()
  }

  const cycleRate = () => {
    const next = nextRate(rate)
    setRate(next)
    if (audio.current) audio.current.playbackRate = next
  }

  return (
    <li className="flex w-64 max-w-full items-center gap-2 rounded-md bg-background/50 p-1.5">
      {/* The element stays mounted with the bubble, so scrolling does not stop the playback. */}
      <audio
        ref={audio}
        src={url ?? undefined}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false)
          setCurrent(0)
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setMetaDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : null)}
      />
      {/* native: audio play control */}
      <button
        type="button"
        onClick={toggle}
        disabled={!url}
        aria-label={isPlaying ? t('messages:voice.pause') : t('messages:voice.play')}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {!url ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : isPlaying ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
      </button>
      {/* native: audio seek bar */}
      <input
        type="range"
        min={0}
        max={total || 1}
        step={0.1}
        value={Math.min(current, total || 1)}
        disabled={!url || !total}
        aria-label={t('messages:voice.seek')}
        onChange={(e) => {
          const at = Number(e.target.value)
          if (audio.current) audio.current.currentTime = at
          setCurrent(at)
        }}
        className="h-1 min-w-0 flex-1 accent-primary"
      />
      <span className="w-10 shrink-0 text-right text-xs text-muted-foreground tnum">{formatDuration(isPlaying || current > 0 ? current : total)}</span>
      {/* native: playback speed toggle */}
      <button
        type="button"
        onClick={cycleRate}
        aria-label={t('messages:voice.speed', { rate: formatNumber(rate) })}
        className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-xs font-medium tnum focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {formatNumber(rate)}×
      </button>
    </li>
  )
}
