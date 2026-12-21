/** Threads without an AI category or summary: what the background run picks up and when it stops. */
import { randomUUID } from 'node:crypto'
import { eq, inArray, isNull } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { config } from '../../shared/config.js'
import { db } from '../../shared/db/client.js'
import { emailMessages, emailThreads } from '../../shared/db/schema/index.js'
import { classifyPendingThreads, summarizePendingThreads } from './email-ai-service.js'

const RUN = randomUUID().slice(0, 8)
const originalBaseUrl = config.localAi.baseUrl
const threadIds: string[] = []
// Rows of other tests must not be classified here.
const others = await db.select({ id: emailThreads.id, aiCategory: emailThreads.aiCategory }).from(emailThreads).where(isNull(emailThreads.deletedAt))
if (others.length > 0) await db.update(emailThreads).set({ aiCategory: 'noise' }).where(inArray(emailThreads.id, others.map((o) => o.id)))

async function makeThread(folder: 'inbox' | 'archive' | 'spam', aiCategory: string | null = null, bodyText = 'Hello') {
  const [thread] = await db
    .insert(emailThreads)
    .values({ subject: `Acme pending ${RUN}`, participants: ['buyer@example.com'], lastMessageAt: new Date(), aiCategory })
    .returning()
  threadIds.push(thread!.id)
  await db.insert(emailMessages).values({
    threadId: thread!.id,
    direction: 'in',
    fromAddress: 'buyer@example.com',
    toAddress: 'contact@example.com',
    subject: `Acme pending ${RUN}`,
    bodyText,
    folder,
  })
  return thread!.id
}

const categoryOf = async (id: string) => (await db.select({ c: emailThreads.aiCategory }).from(emailThreads).where(eq(emailThreads.id, id)))[0]!.c

beforeEach(() => {
  config.localAi.baseUrl = 'http://local-ai.example.com'
})

afterEach(() => vi.restoreAllMocks())

afterAll(async () => {
  config.localAi.baseUrl = originalBaseUrl
  for (const { id, aiCategory } of others) await db.update(emailThreads).set({ aiCategory }).where(eq(emailThreads.id, id))
  await db.delete(emailMessages).where(inArray(emailMessages.threadId, threadIds))
  await db.delete(emailThreads).where(inArray(emailThreads.id, threadIds))
})

it('stops when the model is off, then classifies the same threads on the next run', async () => {
  const pending = [await makeThread('inbox'), await makeThread('archive'), await makeThread('inbox'), await makeThread('inbox')]
  const spam = await makeThread('spam')
  const sorted = await makeThread('inbox', 'invoice')

  const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('connect ECONNREFUSED'))
  expect(await classifyPendingThreads()).toBe(0)
  expect(fetchMock).toHaveBeenCalledTimes(3)

  const content = JSON.stringify({ category: 'lead', priority: 'high', confidence: 0.9, needsReply: true })
  fetchMock.mockImplementation(async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 }))
  expect(await classifyPendingThreads()).toBe(4)
  for (const id of pending) expect(await categoryOf(id)).toBe('lead')
  expect(await categoryOf(spam)).toBeNull()
  expect(await categoryOf(sorted)).toBe('invoice')
})

it('summarizes long or multi-message threads that are not noise, and again after a new message', async () => {
  const long = 'Acme needs a quote. '.repeat(60)
  const lead = await makeThread('inbox', 'lead', long)
  const short = await makeThread('inbox', 'lead')
  const noise = await makeThread('inbox', 'noise', long)
  const summaryOf = async (id: string) => (await db.select({ s: emailThreads.aiSummary }).from(emailThreads).where(eq(emailThreads.id, id)))[0]!.s

  let answer = 'First summary'
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }), { status: 200 }))
  await summarizePendingThreads()
  expect(await summaryOf(lead)).toBe('First summary')
  expect(await summaryOf(short)).toBeNull()
  expect(await summaryOf(noise)).toBeNull()

  answer = 'Second summary'
  await summarizePendingThreads()
  expect(await summaryOf(lead)).toBe('First summary')

  await db.insert(emailMessages).values({ threadId: lead, direction: 'out', fromAddress: 'contact@example.com', toAddress: 'buyer@example.com', subject: 'Re', bodyText: 'Sent', folder: 'inbox' })
  await summarizePendingThreads()
  expect(await summaryOf(lead)).toBe('Second summary')
})
