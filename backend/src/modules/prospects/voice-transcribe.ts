import { eq } from 'drizzle-orm'
import type { FastifyBaseLogger } from 'fastify'
import { config } from '../../shared/config.js'
import { db } from '../../shared/db/client.js'
import { prospectVoiceNotes } from '../../shared/db/schema/index.js'
import { downloadFromR2 } from '../../shared/lib/r2.js'
import { runAsTenant } from '../../shared/lib/tenancy.js'

const MIME_TO_EXT: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
}

export class SttHttpError extends Error {
  constructor(readonly status: number) {
    super(`STT service responded with HTTP ${status}`)
  }
}

export function isLocalSttConfigured(): boolean {
  return Boolean(config.localStt.baseUrl.trim())
}

export function isOfflineOrTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) return false
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return true
  if (err instanceof TypeError) return true
  const cause = (err as { cause?: { code?: string } }).cause
  const code = cause?.code
  return Boolean(
    code &&
      ['ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT', 'ECONNRESET', 'UND_ERR_CONNECT_TIMEOUT'].includes(
        code,
      ),
  )
}

export async function transcribeAudioBuffer(
  audio: Buffer,
  mime: string,
  opts?: { baseUrl?: string; apiKey?: string; timeoutMs?: number; fetchFn?: typeof fetch },
): Promise<string> {
  const baseUrl = (opts?.baseUrl ?? config.localStt.baseUrl).trim().replace(/\/$/, '')
  const apiKey = opts?.apiKey ?? config.localStt.apiKey
  const timeoutMs = opts?.timeoutMs ?? config.localStt.timeoutMs
  const fetchFn = opts?.fetchFn ?? fetch

  const ext = MIME_TO_EXT[mime] ?? 'webm'
  const form = new FormData()
  form.append('file', new Blob([new Uint8Array(audio)], { type: mime }), `voice.${ext}`)
  form.append('language', 'ro')

  const headers: Record<string, string> = {}
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`

  const res = await fetchFn(`${baseUrl}/transcribe`, {
    method: 'POST',
    headers,
    body: form,
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new SttHttpError(res.status)

  const payload = (await res.json()) as { text?: unknown }
  if (typeof payload.text !== 'string') {
    throw new Error('STT response missing text field')
  }
  return payload.text.trim()
}

async function runTranscription(
  tenantId: string,
  voiceNoteId: string,
  r2Key: string,
  mime: string,
  log: FastifyBaseLogger,
): Promise<void> {
  await runAsTenant(tenantId, async () => {
    await db
      .update(prospectVoiceNotes)
      .set({ transcriptStatus: 'processing', transcriptError: null, updatedAt: new Date() })
      .where(eq(prospectVoiceNotes.id, voiceNoteId))

    try {
      const audio = await downloadFromR2(r2Key)
      const text = await transcribeAudioBuffer(audio, mime)
      await db
        .update(prospectVoiceNotes)
        .set({
          transcript: text,
          transcriptStatus: 'done',
          transcriptError: null,
          transcribedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(prospectVoiceNotes.id, voiceNoteId))
    } catch (err) {
      const errorCode = isOfflineOrTimeoutError(err) ? 'OFFLINE' : 'FAILED'
      await db
        .update(prospectVoiceNotes)
        .set({ transcriptStatus: 'failed', transcriptError: errorCode, updatedAt: new Date() })
        .where(eq(prospectVoiceNotes.id, voiceNoteId))
      log.warn({ voiceNoteId, status: errorCode, err }, 'voice note transcription failed')
    }
  })
}

/** Fire-and-forget local transcription; no-op when LOCAL_STT_BASE_URL is empty. */
export function enqueueVoiceTranscription(
  tenantId: string,
  voiceNoteId: string,
  r2Key: string,
  mime: string,
  log: FastifyBaseLogger,
): void {
  if (!isLocalSttConfigured()) return
  void runTranscription(tenantId, voiceNoteId, r2Key, mime, log).catch((err) => {
    log.error({ voiceNoteId, err }, 'voice note transcription job crashed')
  })
}
