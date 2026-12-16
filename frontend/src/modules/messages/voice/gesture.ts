// Pure parts of the voice-note gesture, kept apart from the pointer events so they can be tested.

export const CANCEL_DISTANCE = 80
export const LOCK_DISTANCE = 80
/** A press shorter than this is a tap: it locks the recording instead of ending it on release. */
export const TAP_MS = 300
export const MAX_VOICE_SECONDS = 5 * 60
export const PLAYBACK_RATES = [1, 1.5, 2] as const

export type VoiceGesture = 'cancel' | 'lock' | null

/** dx / dy are the pointer's displacement since the press (negative = left / up). The dominant axis wins. */
export function resolveGesture(dx: number, dy: number): VoiceGesture {
  const left = -dx
  const up = -dy
  if (left > CANCEL_DISTANCE && left >= up) return 'cancel'
  if (up > LOCK_DISTANCE) return 'lock'
  return null
}

export function nextRate(rate: number): number {
  const index = PLAYBACK_RATES.findIndex((r) => r === rate)
  return PLAYBACK_RATES[(index + 1) % PLAYBACK_RATES.length]!
}

// Opus in WebM where the browser can; Safari and some WebViews only do MP4.
const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/mp4']

export function pickRecorderMime(isSupported: (mime: string) => boolean): string | null {
  return MIME_CANDIDATES.find(isSupported) ?? null
}

const EXTENSION: Record<string, string> = { 'audio/webm': 'webm', 'audio/mp4': 'm4a' }

/** `audio/webm;codecs=opus` -> `audio/webm`: the type the message carries, without codec parameters. */
export function baseMime(mime: string): string {
  return mime.split(';')[0]!.trim()
}

export function voiceFileName(mime: string, at: Date = new Date()): string {
  const stamp = at.toISOString().replace(/[-:]/g, '').slice(0, 15)
  return `voice-${stamp}.${EXTENSION[baseMime(mime)] ?? 'webm'}`
}
