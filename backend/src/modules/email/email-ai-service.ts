import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { FastifyBaseLogger } from 'fastify'
import { z } from 'zod'
import { config } from '../../shared/config.js'
import { db } from '../../shared/db/client.js'
import { emailLabels, emailMessages, emailThreads } from '../../shared/db/schema/index.js'
import type { SessionUser } from '../../shared/lib/session.js'
import { runAsTenant } from '../../shared/lib/tenancy.js'
import { getThreadWithMessages } from './inbound-service.js'

const CLASSIFY_TIMEOUT_MS = 45_000
const SUMMARIZE_TIMEOUT_MS = 90_000
const MAX_SUMMARY_MESSAGES = 10
const MAX_SUMMARY_CHARS = 3_000
const MAX_SUMMARY_PER_MSG_CHARS = 1_200
const MAX_CLASSIFY_CHARS = 1_000

/** Strip residual HTML/style blocks, tracking URLs and excessive whitespace before sending to local LLM. */
export function cleanEmailBody(raw: string, maxChars: number): string {
  return raw
    .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[\u200B-\u200D\uFEFF\u00AD\u034F]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxChars)
}

export const EMAIL_CATEGORIES = ['lead', 'offer', 'support', 'invoice', 'accounting', 'alert', 'jobs', 'noise'] as const

export const EmailClassificationSchema = z.object({
  category: z.enum(EMAIL_CATEGORIES),
  priority: z.enum(['low', 'normal', 'high']),
  confidence: z.number().min(0).max(1),
  needsReply: z.boolean(),
  labelName: z.string().nullable().optional(),
})

export type EmailClassification = z.infer<typeof EmailClassificationSchema>

export class EmailAiOfflineError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EmailAiOfflineError'
  }
}

export function isEmailAiConfigured(): boolean {
  return Boolean(config.localAi.baseUrl.trim())
}

function localChatCompletionsUrl(): string {
  const base = config.localAi.baseUrl.trim().replace(/\/+$/, '')
  return base.endsWith('/v1') ? `${base}/chat/completions` : `${base}/v1/chat/completions`
}

function localHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const apiKey = config.localAi.apiKey.trim()
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`
  return headers
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string | null } }>
}

async function callLocalCompletion(body: Record<string, unknown>, timeoutMs: number): Promise<string> {
  let res: Response
  try {
    res = await fetch(localChatCompletionsUrl(), {
      method: 'POST',
      headers: localHeaders(),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (err) {
    throw new EmailAiOfflineError(`Local AI unreachable: ${err instanceof Error ? err.message : String(err)}`)
  }

  if (!res.ok) {
    throw new EmailAiOfflineError(`Local AI returned HTTP ${res.status}`)
  }

  const data = (await res.json()) as ChatCompletionResponse
  const content = data.choices?.[0]?.message?.content?.trim()
  if (!content) {
    throw new Error('Local AI returned empty completion')
  }
  return content
}

const CLASSIFY_SYSTEM_PROMPT = [
  'You are an email classifier for a B2B company. Reply STRICTLY with a valid JSON object and no other text:',
  '{"category":"lead|offer|support|invoice|accounting|alert|jobs|noise","priority":"low|normal|high","confidence":0.0..1.0,"needsReply":true|false}',
  'Categories:',
  '- lead: someone wants to BUY from us or start working with us (quote request, demo request, a prospect replying to our outreach, a new customer signup).',
  '- offer: someone SELLS to us: a quote we asked a supplier for, or an unsolicited sales pitch, partnership pitch or "more clients for you" agency email.',
  '- support: an existing customer or user of our products asks for help or reports a problem, or we ask a supplier\'s support for help.',
  '- invoice: an actual invoice, receipt, payment confirmation, order confirmation or credit note.',
  '- accounting: conversation with our accountant, tax authority (ANAF, SPV), trade register (ONRC), declarations, tax questions.',
  '- alert: automated alerts from our own systems and monitoring (error trackers, uptime monitors, CI failures, health checks, "[vana-dash]" notifications).',
  '- jobs: job applications and candidates, recruiting.',
  '- noise: spam, newsletters, promotions, product updates, trial/onboarding emails, security/login notices, DMARC reports, social network notifications.',
  'Strict rule: spam, trolls, abusive/vulgar contact form messages, newsletters, and phishing/fake invoices from suspicious domains -> category:"noise", priority:"low", needsReply:false.',
].join('\n')

export async function classifyEmailLocal(input: {
  from: string
  subject: string
  bodyText: string
  availableLabels?: string[]
}): Promise<EmailClassification> {
  const body = cleanEmailBody(input.bodyText, MAX_CLASSIFY_CHARS)
  const labelHint = input.availableLabels?.length
    ? `\nAvailable company labels: ${input.availableLabels.join(', ')}. If the email clearly matches one of them, include "labelName":"<exact name>" in JSON, otherwise "labelName":null.`
    : ''
  const userPrompt = `/no_think\nFrom: ${input.from}\nSubject: ${input.subject}\n\n${body}`
  const raw = await callLocalCompletion(
    {
      model: config.localAi.emailModel,
      temperature: 0.1,
      max_tokens: 180,
      stream: false,
      response_format: { type: 'json_object' },
      chat_template_kwargs: { enable_thinking: false },
      messages: [
        { role: 'system', content: CLASSIFY_SYSTEM_PROMPT + labelHint },
        { role: 'user', content: userPrompt },
      ],
    },
    CLASSIFY_TIMEOUT_MS,
  )

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('Local AI returned invalid JSON for email classification')
  }
  return EmailClassificationSchema.parse(parsed)
}

// A small CPU model fills a fixed "who replies" slot even for receipts and notifications, so the
// slot is asked for only when people actually wrote to each other.
const SUMMARIZE_SYSTEM_PROMPT = [
  'Summarize the email conversation in natural, grammatical Romanian. No introductions, no bullet lists, no extra commentary.',
  'Messages marked (in) were received by us, (out) were sent by us.',
  'If it is an automated or one-way message (receipt, invoice, order confirmation, notification, ticket confirmation, newsletter): write ONE sentence with the fact (what, amount, number, date). Do not say anyone needs to reply or act unless the message explicitly asks for it.',
  'If people wrote to each other: 2-3 short sentences: what happened, what is still open, and who needs to reply. If nothing is open, say so briefly.',
  'Only state what the messages say; never guess reasons or add advice. Keep technical terms, product names, codes and company names as written (e.g. bucket, policy, CUI, e-Factura); do not translate them.',
].join('\n')

export async function summarizeMessagesLocal(
  messages: Array<{ from: string; direction: string; bodyText: string; createdAt: string }>,
): Promise<string> {
  const recent = messages.slice(-MAX_SUMMARY_MESSAGES)
  const parts: string[] = []
  let remaining = MAX_SUMMARY_CHARS
  for (const m of recent) {
    if (remaining <= 0) break
    const header = `[${m.createdAt}] (${m.direction}) ${m.from}:\n`
    const body = cleanEmailBody(m.bodyText, MAX_SUMMARY_PER_MSG_CHARS)
    const chunk = `${header}${body}`.slice(0, remaining)
    parts.push(chunk)
    remaining -= chunk.length + 2
  }

  const userPrompt = `/no_think\n${parts.join('\n\n')}`
  return callLocalCompletion(
    {
      model: config.localAi.emailModel,
      temperature: 0.1,
      max_tokens: 220,
      stream: false,
      chat_template_kwargs: { enable_thinking: false },
      messages: [
        { role: 'system', content: SUMMARIZE_SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
    },
    SUMMARIZE_TIMEOUT_MS,
  )
}

export function enqueueEmailClassification(
  tenantId: string,
  threadId: string,
  messageId: string,
  input: { from: string; subject: string; bodyText: string },
  log?: FastifyBaseLogger,
): void {
  if (!isEmailAiConfigured()) return

  void runAsTenant(tenantId, async () => {
    try {
      const labels = await db
        .select({ id: emailLabels.id, name: emailLabels.name })
        .from(emailLabels)
        .where(and(isNull(emailLabels.deletedAt), isNull(emailLabels.ownerUserId)))
      const result = await classifyEmailLocal({
        ...input,
        availableLabels: labels.map((l) => l.name),
      })
      await db
        .update(emailThreads)
        .set({
          aiCategory: result.category,
          aiPriority: result.priority,
          aiConfidence: result.confidence.toFixed(2),
          aiNeedsReply: result.needsReply,
          aiClassifiedMessageId: messageId,
          aiUpdatedAt: new Date(),
        })
        .where(eq(emailThreads.id, threadId))
      if (result.confidence >= 0.75 && result.labelName) {
        const wanted = result.labelName.trim().toLowerCase()
        const matched = labels.find((l) => l.name.trim().toLowerCase() === wanted)
        if (matched) {
          await db
            .update(emailMessages)
            .set({ labelId: matched.id, updatedAt: new Date() })
            .where(and(eq(emailMessages.id, messageId), isNull(emailMessages.labelId)))
        }
      }
      log?.info({ threadId, messageId, category: result.category }, '[email-ai] classified thread')
    } catch (err) {
      // GDPR: never log email subject or body.
      const msg = err instanceof Error ? err.message : String(err)
      if (log) log.warn({ threadId, messageId, err: msg }, '[email-ai] classification failed')
      else console.warn(`[email-ai] classification failed for thread=${threadId} message=${messageId}: ${msg}`)
    }
  })
}

const RETRY_AFTER_MS = 24 * 60 * 60 * 1000
const MAX_OFFLINE_IN_A_ROW = 3
// shortcut: kept in memory, so a restart tries the failed ones again; a column if they pile up.
const retryAfter = new Map<string, number>()

/**
 * Categories for threads that have none: mail from before the classifier existed, or received while
 * the local model was off. One at a time, newest first. Labels are left alone: on old mail they
 * would change what the person already sorted. A thread that fails waits a day.
 */
export async function classifyPendingThreads(): Promise<number> {
  if (!isEmailAiConfigured()) return 0
  const pending = await db
    .select({ id: emailThreads.id })
    .from(emailThreads)
    .where(
      and(
        isNull(emailThreads.deletedAt),
        isNull(emailThreads.aiCategory),
        sql`EXISTS (SELECT 1 FROM email_messages m WHERE m.thread_id = ${emailThreads.id} AND m.direction = 'in'
          AND m.folder NOT IN ('trash', 'spam') AND m.deleted_at IS NULL)`,
      ),
    )
    .orderBy(desc(emailThreads.lastMessageAt))

  return runOneByOne('classify', pending, async (id) => {
    const [message] = await db
      .select({ id: emailMessages.id, from: emailMessages.fromAddress, subject: emailMessages.subject, bodyText: emailMessages.bodyText })
      .from(emailMessages)
      .where(and(eq(emailMessages.threadId, id), eq(emailMessages.direction, 'in'), isNull(emailMessages.deletedAt)))
      .orderBy(desc(emailMessages.createdAt))
      .limit(1)
    if (!message) return
    const result = await classifyEmailLocal({ from: message.from, subject: message.subject, bodyText: message.bodyText ?? '' })
    // Still without a category: a message received meanwhile was classified on its own.
    await db
      .update(emailThreads)
      .set({
        aiCategory: result.category,
        aiPriority: result.priority,
        aiConfidence: result.confidence.toFixed(2),
        aiNeedsReply: result.needsReply,
        aiClassifiedMessageId: message.id,
        aiUpdatedAt: new Date(),
      })
      .where(and(eq(emailThreads.id, id), isNull(emailThreads.aiCategory)))
  })
}

// Under this a single message is as quick to read as its summary.
const MIN_SUMMARY_BODY_CHARS = 600
// A summary takes up to a minute on a CPU; a small batch lets new mail go first on the next tick.
const SUMMARIES_PER_RUN = 20

/**
 * Summaries for threads worth one: not noise, and either several messages or a long one. Written
 * again when a message is added. Runs after the categories, which decide what is noise.
 */
export async function summarizePendingThreads(): Promise<number> {
  if (!isEmailAiConfigured()) return 0
  const pending = await db
    .select({ id: emailThreads.id })
    .from(emailThreads)
    .where(
      and(
        isNull(emailThreads.deletedAt),
        inArray(emailThreads.aiCategory, ['lead', 'offer', 'support', 'invoice', 'accounting', 'jobs']),
        sql`EXISTS (SELECT 1 FROM email_messages m WHERE m.thread_id = ${emailThreads.id} AND m.direction = 'in'
          AND m.folder NOT IN ('trash', 'spam') AND m.deleted_at IS NULL)`,
        sql`(SELECT count(*) > 1 OR max(length(m.body_text)) > ${MIN_SUMMARY_BODY_CHARS} FROM email_messages m
          WHERE m.thread_id = ${emailThreads.id} AND m.deleted_at IS NULL)`,
        sql`${emailThreads.aiSummaryLastMessageId} IS DISTINCT FROM (SELECT m.id FROM email_messages m
          WHERE m.thread_id = ${emailThreads.id} AND m.deleted_at IS NULL ORDER BY m.created_at DESC LIMIT 1)`,
      ),
    )
    .orderBy(desc(emailThreads.lastMessageAt))
    // Room for the ones that wait a day, or they would fill the batch.
    .limit(SUMMARIES_PER_RUN + retryAfter.size)

  return runOneByOne('summary', pending, async (id) => {
    const newest = await db
      .select()
      .from(emailMessages)
      .where(and(eq(emailMessages.threadId, id), isNull(emailMessages.deletedAt)))
      .orderBy(desc(emailMessages.createdAt))
      .limit(MAX_SUMMARY_MESSAGES)
    if (newest.length === 0) return
    await storeSummary(id, newest)
  })
}

/** Runs a model call per thread. A failed thread waits a day; a model that is off ends the run. */
async function runOneByOne(kind: 'classify' | 'summary', threads: Array<{ id: string }>, call: (id: string) => Promise<void>): Promise<number> {
  let done = 0
  let offline: string[] = []
  for (const { id } of threads) {
    const key = `${kind}:${id}`
    if ((retryAfter.get(key) ?? 0) > Date.now()) continue
    try {
      await call(id)
      done += 1
      offline = []
    } catch (err) {
      retryAfter.set(key, Date.now() + RETRY_AFTER_MS)
      if (!(err instanceof EmailAiOfflineError)) continue
      offline.push(key)
      if (offline.length < MAX_OFFLINE_IN_A_ROW) continue
      // The model is off, not these emails at fault: the next run starts with them again.
      for (const failed of offline) retryAfter.delete(failed)
      break
    }
  }
  return done
}

/** `newestFirst` is the order the thread is read in; the model gets it oldest first. */
async function storeSummary(threadId: string, newestFirst: Array<typeof emailMessages.$inferSelect>): Promise<{ summary: string; updatedAt: Date }> {
  const summary = await summarizeMessagesLocal(
    [...newestFirst].reverse().map((m) => ({
      from: m.fromAddress,
      direction: m.direction,
      bodyText: m.bodyText ?? '',
      createdAt: (m.receivedAt ?? m.createdAt).toISOString(),
    })),
  )
  const updatedAt = new Date()
  await db
    .update(emailThreads)
    .set({ aiSummary: summary, aiSummaryLastMessageId: newestFirst[0]?.id ?? null, aiUpdatedAt: updatedAt })
    .where(eq(emailThreads.id, threadId))
  return { summary, updatedAt }
}

export async function summarizeThreadForUser(
  me: SessionUser,
  threadId: string,
): Promise<{ summary: string; cached: boolean; updatedAt: Date | null } | null> {
  const detail = await getThreadWithMessages(me, threadId)
  if (!detail) return null

  const latestMessageId = detail.messages[0]?.id ?? null
  if (detail.thread.aiSummary && detail.thread.aiSummaryLastMessageId === latestMessageId) {
    return {
      summary: detail.thread.aiSummary,
      cached: true,
      updatedAt: detail.thread.aiUpdatedAt,
    }
  }

  const { summary, updatedAt } = await storeSummary(threadId, detail.messages)
  return { summary, cached: false, updatedAt }
}

export async function classifyThreadForUser(
  me: SessionUser,
  threadId: string,
): Promise<(EmailClassification & { messageId: string | null; updatedAt: Date }) | null> {
  const detail = await getThreadWithMessages(me, threadId)
  if (!detail) return null

  const latest = detail.messages[0]
  if (!latest) return null

  const result = await classifyEmailLocal({
    from: latest.fromAddress,
    subject: latest.subject,
    bodyText: latest.bodyText ?? '',
  })
  const updatedAt = new Date()
  await db
    .update(emailThreads)
    .set({
      aiCategory: result.category,
      aiPriority: result.priority,
      aiConfidence: result.confidence.toFixed(2),
      aiNeedsReply: result.needsReply,
      aiClassifiedMessageId: latest.id,
      aiUpdatedAt: updatedAt,
    })
    .where(eq(emailThreads.id, threadId))

  return { ...result, messageId: latest.id, updatedAt }
}
