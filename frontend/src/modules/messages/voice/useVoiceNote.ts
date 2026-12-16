import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { toast } from 'sonner'
import { t } from '@/shared/lib/i18n'
import { baseMime, MAX_VOICE_SECONDS, pickRecorderMime, resolveGesture, TAP_MS, voiceFileName } from './gesture'

// Plain `{ audio: true }` gets Android's call profile, which muffles the voice (commit 7ef22eec).
const MIC_CONSTRAINTS: MediaTrackConstraints = { echoCancellation: false, noiseSuppression: false, autoGainControl: true }
const AUDIO_BITS_PER_SECOND = 64_000
const TICK_MS = 250

export type VoicePhase = 'idle' | 'holding' | 'locked'

export const canRecordVoice = () => typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)

function micErrorKey(err: unknown) {
  const name = err instanceof DOMException ? err.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'messages:voice.denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'messages:voice.noMic'
  return 'messages:voice.micFailed'
}

/**
 * Hold-to-record state machine of the composer: hold records, slide left cancels, slide up locks, a
 * tap (or the keyboard) locks. Releasing a hold, or Stop in the locked bar, hands the file to onDone.
 */
export function useVoiceNote(onDone: (file: File, durationSec: number) => void, resetKey: string) {
  const [phase, setPhase] = useState<VoicePhase>('idle')
  const [seconds, setSeconds] = useState(0)

  const recorder = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const chunks = useRef<Blob[]>([])
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const startedAt = useRef(0)
  const pressAt = useRef(0)
  const origin = useRef({ x: 0, y: 0 })
  // Each press gets a number: a stale getUserMedia answer must not start a recording nobody wants.
  const session = useRef(0)
  const released = useRef(false)
  // The click that follows a pointer press must not act twice (tap-lock, then Send).
  const swallowClick = useRef(false)
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone

  const releaseMic = useCallback(() => {
    if (timer.current) clearInterval(timer.current)
    timer.current = null
    stream.current?.getTracks().forEach((track) => track.stop())
    stream.current = null
  }, [])

  const stop = useCallback(
    (send: boolean) => {
      session.current += 1
      const active = recorder.current
      recorder.current = null
      if (active && active.state !== 'inactive') {
        const durationSec = Math.min(MAX_VOICE_SECONDS, Math.max(1, Math.round((Date.now() - startedAt.current) / 1000)))
        const mime = active.mimeType
        if (send) {
          active.onstop = () => {
            const type = baseMime(mime || chunks.current[0]?.type || 'audio/webm')
            const file = new File(chunks.current, voiceFileName(type), { type })
            onDoneRef.current(file, durationSec)
          }
        } else {
          active.onstop = null
        }
        active.stop()
      }
      releaseMic()
      setPhase('idle')
      setSeconds(0)
    },
    [releaseMic],
  )

  const begin = useCallback(async () => {
    const mine = ++session.current
    const mime = pickRecorderMime((m) => MediaRecorder.isTypeSupported(m))
    if (!mime) {
      toast.error(t('messages:voice.unsupported'))
      return
    }
    setPhase('holding')
    setSeconds(0)
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: MIC_CONSTRAINTS })
      if (session.current !== mine) {
        media.getTracks().forEach((track) => track.stop())
        return
      }
      stream.current = media
      chunks.current = []
      const next = new MediaRecorder(media, { mimeType: mime, audioBitsPerSecond: AUDIO_BITS_PER_SECOND })
      next.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.current.push(e.data)
      }
      recorder.current = next
      next.start()
      startedAt.current = Date.now()
      // A tap, or a hold released while the permission prompt was open: keep recording, locked.
      if (released.current) setPhase('locked')
      timer.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt.current) / 1000)
        setSeconds(elapsed)
        if (elapsed >= MAX_VOICE_SECONDS) stop(true)
      }, TICK_MS)
    } catch (err) {
      if (session.current === mine) {
        releaseMic()
        setPhase('idle')
        toast.error(t(micErrorKey(err)))
      }
    }
  }, [releaseMic, stop])

  // A recording belongs to the conversation it was started in.
  useEffect(() => () => stop(false), [resetKey, stop])

  useEffect(
    () => () => {
      session.current += 1
      if (recorder.current && recorder.current.state !== 'inactive') {
        recorder.current.onstop = null
        recorder.current.stop()
      }
      releaseMic()
    },
    [releaseMic],
  )

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (phase !== 'idle' || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    pressAt.current = Date.now()
    swallowClick.current = true
    origin.current = { x: e.clientX, y: e.clientY }
    released.current = false
    void begin()
  }

  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (phase !== 'holding' || released.current) return
    const next = resolveGesture(e.clientX - origin.current.x, e.clientY - origin.current.y)
    if (next === 'cancel') stop(false)
    else if (next === 'lock') {
      released.current = true
      setPhase('locked')
    }
  }

  const onPointerUp = () => {
    setTimeout(() => (swallowClick.current = false), 50)
    if (phase !== 'holding' || released.current) return
    released.current = true
    if (!recorder.current) {
      // Still waiting for the microphone: begin() locks once it is there.
      return
    }
    if (Date.now() - pressAt.current < TAP_MS) setPhase('locked')
    else stop(true)
  }

  const onPointerCancel = () => {
    if (phase === 'holding' && !released.current) stop(false)
  }

  // Keyboard (Enter / Space) and screen readers: no pointer, so a click starts a locked recording.
  const onClick = () => {
    if (swallowClick.current) return
    if (phase === 'idle') {
      released.current = true
      void begin()
    } else if (phase === 'locked') stop(true)
  }

  return {
    phase,
    seconds,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onClick,
    send: () => stop(true),
    cancel: () => stop(false),
  }
}
