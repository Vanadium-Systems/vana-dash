import { describe, expect, it, vi } from 'vitest'
import { isOfflineOrTimeoutError, SttHttpError, transcribeAudioBuffer } from './voice-transcribe.js'

describe('transcribeAudioBuffer', () => {
  it('sends audio as multipart FormData and returns trimmed transcript', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ text: '  Am discutat despre ofertă.  ' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const text = await transcribeAudioBuffer(Buffer.from('fake-audio'), 'audio/webm', {
      baseUrl: 'http://stt.local:8000/',
      apiKey: 'secret-token',
      timeoutMs: 5000,
      fetchFn: fetchMock,
    })

    expect(text).toBe('Am discutat despre ofertă.')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('http://stt.local:8000/transcribe')
    expect(init?.method).toBe('POST')
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer secret-token')
    expect(init?.body).toBeInstanceOf(FormData)
    expect((init?.body as FormData).get('language')).toBe('ro')
  })

  it('throws SttHttpError on non-2xx responses and classifies it as non-offline', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('Internal Error', { status: 500 }))

    let caught: unknown
    try {
      await transcribeAudioBuffer(Buffer.from('fake-audio'), 'audio/webm', {
        baseUrl: 'http://stt.local:8000',
        fetchFn: fetchMock,
      })
    } catch (err) {
      caught = err
    }

    expect(caught).toBeInstanceOf(SttHttpError)
    expect((caught as SttHttpError).status).toBe(500)
    expect(isOfflineOrTimeoutError(caught)).toBe(false)
  })

  it('classifies network failures and timeouts as OFFLINE', async () => {
    const netErr = new TypeError('fetch failed')
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(netErr)

    await expect(
      transcribeAudioBuffer(Buffer.from('fake-audio'), 'audio/webm', {
        baseUrl: 'http://stt.local:8000',
        fetchFn: fetchMock,
      }),
    ).rejects.toThrow(TypeError)

    expect(isOfflineOrTimeoutError(netErr)).toBe(true)

    const timeoutErr = new DOMException('The operation timed out', 'TimeoutError')
    expect(isOfflineOrTimeoutError(timeoutErr)).toBe(true)
  })
})
