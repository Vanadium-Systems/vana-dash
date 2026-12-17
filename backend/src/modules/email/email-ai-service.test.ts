import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { config } from '../../shared/config.js'
import {
  classifyEmailLocal,
  EmailAiOfflineError,
  isEmailAiConfigured,
  summarizeMessagesLocal,
} from './email-ai-service.js'

describe('email-ai-service', () => {
  const originalBaseUrl = config.localAi.baseUrl
  const originalApiKey = config.localAi.apiKey
  const originalEmailModel = config.localAi.emailModel

  beforeEach(() => {
    config.localAi.baseUrl = 'http://server-1.local:8080'
    config.localAi.apiKey = 'test-local-key'
    config.localAi.emailModel = 'qwen3.5-4b'
  })

  afterEach(() => {
    config.localAi.baseUrl = originalBaseUrl
    config.localAi.apiKey = originalApiKey
    config.localAi.emailModel = originalEmailModel
    vi.restoreAllMocks()
  })

  it('reports configured state from localAi.baseUrl', () => {
    expect(isEmailAiConfigured()).toBe(true)
    config.localAi.baseUrl = '   '
    expect(isEmailAiConfigured()).toBe(false)
  })

  it('classifies a valid email using local chat completions', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  category: 'lead',
                  priority: 'high',
                  confidence: 0.92,
                  needsReply: true,
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const result = await classifyEmailLocal({
      from: 'buyer@acme.example.com',
      subject: 'Request for quote',
      bodyText: 'Hello, we need a quote for 20 seats.',
    })

    expect(result).toEqual({
      category: 'lead',
      priority: 'high',
      confidence: 0.92,
      needsReply: true,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('http://server-1.local:8080/v1/chat/completions')
    const headers = init?.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer test-local-key')
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>
    expect(body.model).toBe('qwen3.5-4b')
    expect(body.response_format).toEqual({ type: 'json_object' })
    expect(body.chat_template_kwargs).toEqual({ enable_thinking: false })
  })

  it('throws on invalid JSON from local model', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: 'not valid json {' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    await expect(
      classifyEmailLocal({
        from: 'user@example.com',
        subject: 'Hello',
        bodyText: 'Test body',
      }),
    ).rejects.toThrow('invalid JSON')
  })

  it('throws EmailAiOfflineError on network failure or timeout', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('fetch failed'))

    await expect(
      classifyEmailLocal({
        from: 'user@example.com',
        subject: 'Hello',
        bodyText: 'Test body',
      }),
    ).rejects.toBeInstanceOf(EmailAiOfflineError)
  })

  it('summarizes messages via local model and caps to last 10 messages', async () => {
    config.localAi.baseUrl = 'http://server-1.local:8080/v1/'
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: 'Clientul a cerut o ofertă și așteaptă răspuns cu prețul final.',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const messages = Array.from({ length: 12 }, (_, i) => ({
      from: `person${i}@example.com`,
      direction: i % 2 === 0 ? 'in' : 'out',
      bodyText: `Message number ${i}`,
      createdAt: `2026-12-01T10:${String(i).padStart(2, '0')}:00.000Z`,
    }))

    const summary = await summarizeMessagesLocal(messages)
    expect(summary).toBe('Clientul a cerut o ofertă și așteaptă răspuns cu prețul final.')
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('http://server-1.local:8080/v1/chat/completions')
    const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> }
    const userContent = body.messages[1]?.content ?? ''
    expect(userContent).not.toContain('person0@example.com')
    expect(userContent).not.toContain('person1@example.com')
    expect(userContent).toContain('person2@example.com')
    expect(userContent).toContain('person11@example.com')
  })
})
