/**
 * Thread list rows (snippet, attachment chips, filters), the search suggestions and the
 * attachments zip. Mailbox visibility is checked on the suggestions and the zip, the two paths
 * that read across threads and messages.
 */
import { randomUUID } from 'node:crypto'
import argon2 from 'argon2'
import { eq, inArray } from 'drizzle-orm'
import { unzipSync } from 'fflate'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../shared/db/client.js'
import { emailAttachments, emailLabels, emailMessages, emailThreadReads, emailThreads, roles, users } from '../../shared/db/schema/index.js'
import { effectiveFeatures, type SessionUser } from '../../shared/lib/session.js'
import { buildMessageAttachmentsZip } from './attachments-zip.js'
import { getThreadWithMessages, getUnreadCounts, listThreads, suggestSearch } from './inbound-service.js'
import { markThreadRead } from './mailboxes.js'

// readDocument is only replaced inside the zip tests, to avoid writing 100 MB to disk.
const storage = vi.hoisted(() => ({ read: null as null | ((path: string) => Promise<Buffer>) }))
vi.mock('../../shared/lib/storage.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../shared/lib/storage.js')>()
  return { ...actual, readDocument: (path: string) => (storage.read ? storage.read(path) : actual.readDocument(path)) }
})

const RUN = randomUUID().slice(0, 8)
const FEATURES = ['email.view']
const threadIds: string[] = []

const [role] = await db.insert(roles).values({ name: `Test threads list ${RUN}`, kind: 'custom', features: FEATURES }).returning()
const [userRow] = await db
  .insert(users)
  .values({ email: `anna-${RUN}@example.com`, passwordHash: await argon2.hash('acme-test-password'), displayName: 'anna', roleId: role!.id })
  .returning()

function personWith(mailboxes: string[] | null): SessionUser {
  return {
    id: userRow!.id,
    email: userRow!.email,
    displayName: 'anna',
    role: { id: role!.id, name: role!.name, kind: 'custom' },
    isPlatformAdmin: false,
    features: effectiveFeatures(FEATURES, 'custom'),
    mailboxes,
    status: 'active',
    lastSeenAt: null,
    notificationPrefs: null,
    navLayout: null,
    updatesSeenAt: null,
    locale: 'ro',
    displayCurrency: 'RON',
    sessionVersion: 1,
  }
}

// null = every mailbox, so the list shows exactly what the filters select.
const everything = personWith(null)

async function makeThread(opts: {
  from: string
  to?: string
  subject?: string
  bodyText?: string
  lastMessageAt?: Date
  attachments?: Array<{ filename: string; disposition?: 'inline' | 'attachment' | null; storagePath?: string }>
}) {
  const subject = opts.subject ?? `Acme list ${RUN} ${randomUUID().slice(0, 6)}`
  const [thread] = await db
    .insert(emailThreads)
    .values({ subject, participants: [opts.from, opts.to ?? 'contact@vanadium.systems'], lastMessageAt: opts.lastMessageAt ?? new Date() })
    .returning()
  threadIds.push(thread!.id)
  const [message] = await db
    .insert(emailMessages)
    .values({
      threadId: thread!.id,
      direction: 'in',
      fromAddress: opts.from,
      toAddress: opts.to ?? 'contact@vanadium.systems',
      subject,
      bodyText: opts.bodyText ?? 'Hello from Acme',
      receivedAt: opts.lastMessageAt ?? new Date(),
    })
    .returning()
  for (const [i, att] of (opts.attachments ?? []).entries()) {
    await db.insert(emailAttachments).values({
      messageId: message!.id,
      filename: att.filename,
      storagePath: att.storagePath ?? `email-attachments/acme-${RUN}/${i}`,
      contentType: 'application/octet-stream',
      disposition: att.disposition ?? null,
    })
  }
  return { thread: thread!, message: message! }
}

afterEach(() => {
  storage.read = null
})

afterAll(async () => {
  await db.delete(emailThreadReads).where(eq(emailThreadReads.userId, userRow!.id))
  if (threadIds.length) {
    await db.delete(emailMessages).where(inArray(emailMessages.threadId, threadIds))
    await db.delete(emailThreads).where(inArray(emailThreads.id, threadIds))
  }
  await db.delete(users).where(eq(users.id, userRow!.id))
  await db.delete(roles).where(eq(roles.id, role!.id))
})

describe('listThreads: snippet and attachment chips', () => {
  it('collapses whitespace in the snippet and cuts it at 140 characters', async () => {
    const words = Array.from({ length: 80 }, (_, i) => `word${i}`).join('  \n\n\t ')
    const { thread } = await makeThread({ from: `snippet-${RUN}@example.com`, bodyText: `  ${words}  ` })

    const [row] = (await listThreads(everything, { from: `snippet-${RUN}`, limit: 10 })).filter((t) => t.id === thread.id)

    expect(row!.snippet.length).toBeLessThanOrEqual(140)
    expect(row!.snippet.length).toBeGreaterThan(100)
    expect(row!.snippet).not.toMatch(/\s{2}|[\n\t]/)
    expect(row!.snippet.startsWith('word0 word1 word2')).toBe(true)
  })

  it('keeps a short body whole, with whitespace collapsed', async () => {
    const { thread } = await makeThread({ from: `short-${RUN}@example.com`, bodyText: 'Hi   there,\n\nAcme   team' })
    const [row] = (await listThreads(everything, { from: `short-${RUN}`, limit: 10 })).filter((t) => t.id === thread.id)
    expect(row!.snippet).toBe('Hi there, Acme team')
  })

  it('returns at most 3 attachment chips and leaves inline images out', async () => {
    const { thread } = await makeThread({
      from: `chips-${RUN}@example.com`,
      attachments: [
        { filename: 'logo.png', disposition: 'inline' },
        { filename: 'a.pdf', disposition: 'attachment' },
        { filename: 'b.pdf', disposition: null },
        { filename: 'c.pdf', disposition: 'attachment' },
        { filename: 'd.pdf', disposition: 'attachment' },
      ],
    })
    const [row] = (await listThreads(everything, { from: `chips-${RUN}`, limit: 10 })).filter((t) => t.id === thread.id)

    expect(row!.attachments).toHaveLength(3)
    expect(row!.attachments.map((a) => a.filename)).not.toContain('logo.png')
    expect(row!.attachmentNames).toHaveLength(4)
    expect(row!.hasAttachment).toBe(true)
  })

  it('a thread with only an inline image has no chips and no paperclip', async () => {
    const { thread } = await makeThread({ from: `inline-${RUN}@example.com`, attachments: [{ filename: 'logo.png', disposition: 'inline' }] })
    const [row] = (await listThreads(everything, { from: `inline-${RUN}`, limit: 10 })).filter((t) => t.id === thread.id)
    expect(row!.attachments).toEqual([])
    expect(row!.hasAttachment).toBe(false)
  })
})

describe('listThreads: filters', () => {
  it('from, unread and after narrow the list', async () => {
    const fresh = await makeThread({ from: `fresh-${RUN}@example.com`, lastMessageAt: new Date() })
    const old = await makeThread({ from: `old-${RUN}@example.com`, lastMessageAt: new Date('2020-01-01T00:00:00Z') })
    const readOne = await makeThread({ from: `read-${RUN}@example.com`, lastMessageAt: new Date() })
    await markThreadRead(everything, readOne.thread.id, new Date(Date.now() + 60_000))
    const ids = async (query: Parameters<typeof listThreads>[1]) =>
      (await listThreads(everything, { limit: 200, ...query })).map((t) => t.id)

    // `from`: only the sender asked for.
    expect(await ids({ from: `fresh-${RUN}` })).toEqual([fresh.thread.id])

    // `unread`: the thread the person already read drops out.
    const unread = await ids({ from: RUN, unread: true })
    expect(unread).toContain(fresh.thread.id)
    expect(unread).toContain(old.thread.id)
    expect(unread).not.toContain(readOne.thread.id)

    // `after`: the old thread is before the date.
    const recent = await ids({ from: RUN, after: '2024-01-01T00:00:00.000Z' })
    expect(recent).toContain(fresh.thread.id)
    expect(recent).not.toContain(old.thread.id)

    // `before` is the mirror image.
    const older = await ids({ from: RUN, before: '2024-01-01T00:00:00.000Z' })
    expect(older).toEqual([old.thread.id])

    // All of them together.
    const combined = await ids({ from: RUN, unread: true, after: '2024-01-01T00:00:00.000Z' })
    expect(combined).toContain(fresh.thread.id)
    expect(combined).not.toContain(old.thread.id)
    expect(combined).not.toContain(readOne.thread.id)
  })
})

describe('listThreads: AI category', () => {
  it('shows only the threads of the category', async () => {
    const invoice = await makeThread({ from: 'billing@example.com' })
    const unsorted = await makeThread({ from: 'other@example.com' })
    const id = invoice.thread.id
    await db.update(emailThreads).set({ aiCategory: 'invoice' }).where(eq(emailThreads.id, id))
    const rows = await listThreads(everything, { category: 'invoice', limit: 200 })
    expect(rows.map((r) => r.id)).toContain(id)
    expect(rows.map((r) => r.id)).not.toContain(unsorted.thread.id)
  })
})

describe('listThreads: inbox tabs', () => {
  it('keeps noise, alerts and offers out of Primary and gives each its own tab', async () => {
    const from = `tabs-${RUN}@example.com`
    const made: Record<string, string> = {}
    for (const category of [null, 'lead', 'offer', 'alert', 'noise'] as const) {
      const { thread } = await makeThread({ from })
      if (category) await db.update(emailThreads).set({ aiCategory: category }).where(eq(emailThreads.id, thread.id))
      made[category ?? 'none'] = thread.id
    }
    const ids = async (tab: 'primary' | 'offers' | 'alerts' | 'noise') =>
      (await listThreads(everything, { folder: 'inbox', from, tab, limit: 200 })).map((r) => r.id)
    expect((await ids('primary')).sort()).toEqual([made.none, made.lead].sort())
    expect(await ids('offers')).toEqual([made.offer])
    expect(await ids('alerts')).toEqual([made.alert])
    expect(await ids('noise')).toEqual([made.noise])
  })
})

describe('listThreads: search', () => {
  const search = async (q: string) => (await listThreads(everything, { q, limit: 200 })).filter((t) => threadIds.includes(t.id))

  it('finds part of a word, without diacritics, in the text and in file names, and shows the match', async () => {
    const { thread } = await makeThread({
      from: `anna.${RUN}@example.com`,
      subject: `Acme ${RUN}`,
      bodyText: `${'Intro text. '.repeat(30)}Te aștept la ședința${RUN} de luni`,
      attachments: [{ filename: `Oferta-${RUN}-final.pdf` }],
    })
    for (const q of [`sedinta${RUN}`, `edinta${RUN.slice(0, 6)}`, `oferta-${RUN}`, `luni anna.${RUN}`]) {
      expect((await search(q)).map((t) => t.id), q).toEqual([thread.id])
    }
    expect((await search(`sedinta${RUN}`))[0]!.snippet).toContain(`ședința${RUN}`)
    expect(await search(`sedinta${RUN} inexistent${RUN}`)).toEqual([])
  })

  it('forgives a typo only when the word is found nowhere', async () => {
    const { thread: contact } = await makeThread({ from: 'contact@example.com', subject: 'Acme hello' })
    const { thread: contract } = await makeThread({ from: 'buyer@example.com', subject: 'Acme contract' })
    const ids = (await search('contract')).map((t) => t.id)
    expect(ids).toContain(contract.id)
    expect(ids).not.toContain(contact.id)
    expect((await search('conntract')).map((t) => t.id)).toContain(contract.id)
  })
})

describe('suggestSearch', () => {
  it('never returns a thread or an address from a mailbox the person cannot see', async () => {
    // A token only these two threads carry, so the 5-row limit cannot push them out.
    const token = `sug${RUN}`
    const hiddenFrom = `hidden-${token}@example.com`
    const visibleFrom = `visible-${token}@example.com`
    const visible = await makeThread({ from: visibleFrom, to: 'contact@vanadium.systems', subject: `Acme visible ${token}` })
    const hidden = await makeThread({ from: hiddenFrom, to: 'stefan@vanadium.systems', subject: `Acme hidden ${token}` })

    const contactOnly = await suggestSearch(personWith(['contact']), token)
    const threadsSeen = contactOnly.threads.map((t) => t.id)
    expect(threadsSeen).toContain(visible.thread.id)
    expect(threadsSeen).not.toContain(hidden.thread.id)
    expect(contactOnly.addresses).toContain(visibleFrom)
    expect(contactOnly.addresses).not.toContain(hiddenFrom)

    // Control: with every mailbox the hidden thread does match, so the filter is what hid it.
    const all = await suggestSearch(everything, token)
    expect(all.threads.map((t) => t.id)).toContain(hidden.thread.id)

    // A person with no mailbox sees nothing.
    expect((await suggestSearch(personWith([]), token)).threads).toEqual([])
  })
})

describe('getThreadWithMessages: AI summary', () => {
  it('is hidden from a person who cannot read every message it covers', async () => {
    const { thread } = await makeThread({ from: 'buyer@example.com', to: 'contact@vanadium.systems' })
    await db.update(emailThreads).set({ aiSummary: 'Acme summary' }).where(eq(emailThreads.id, thread.id))
    expect((await getThreadWithMessages(personWith(['contact']), thread.id))!.thread.aiSummary).toBe('Acme summary')

    await db.insert(emailMessages).values({ threadId: thread.id, direction: 'in', fromAddress: 'buyer@example.com', toAddress: 'stefan@vanadium.systems', subject: 'Acme', bodyText: 'Private' })
    expect((await getThreadWithMessages(personWith(['contact']), thread.id))!.thread.aiSummary).toBeNull()
    expect((await getThreadWithMessages(everything, thread.id))!.thread.aiSummary).toBe('Acme summary')
  })
})

describe('buildMessageAttachmentsZip', () => {
  it('zips the visible attachments, numbering duplicate names', async () => {
    const { message } = await makeThread({
      from: `zip-${RUN}@example.com`,
      subject: `Acme zip ${RUN}`,
      attachments: [
        { filename: 'offer.txt', storagePath: `acme-${RUN}/1` },
        { filename: 'offer.txt', storagePath: `acme-${RUN}/2` },
        { filename: 'logo.png', disposition: 'inline', storagePath: `acme-${RUN}/3` },
      ],
    })
    storage.read = async (path) => Buffer.from(`content of ${path}`)

    const result = await buildMessageAttachmentsZip(personWith(['contact']), message.id)

    expect(result.kind).toBe('ok')
    if (result.kind !== 'ok') return
    expect(result.fileName).toBe(`Acme zip ${RUN}.zip`)
    const files = unzipSync(new Uint8Array(result.buffer))
    expect(Object.keys(files).sort()).toEqual(['offer (2).txt', 'offer.txt'])
  })

  it("answers 'too-large' when the files add up past the cap", async () => {
    const { message } = await makeThread({
      from: `big-${RUN}@example.com`,
      attachments: [
        { filename: 'one.bin', storagePath: `acme-${RUN}/big1` },
        { filename: 'two.bin', storagePath: `acme-${RUN}/big2` },
      ],
    })
    const big = Buffer.alloc(60 * 1024 * 1024)
    storage.read = async () => big

    expect((await buildMessageAttachmentsZip(personWith(['contact']), message.id)).kind).toBe('too-large')
  })

  it("answers 'not-found' for a message on a mailbox the person cannot see", async () => {
    const { message } = await makeThread({
      from: `other-${RUN}@example.com`,
      to: 'stefan@vanadium.systems',
      attachments: [{ filename: 'offer.txt', storagePath: `acme-${RUN}/hidden` }],
    })
    storage.read = async () => Buffer.from('secret')

    expect(await buildMessageAttachmentsZip(personWith(['contact']), message.id)).toEqual({ kind: 'not-found' })
    expect((await buildMessageAttachmentsZip(everything, message.id)).kind).toBe('ok')
  })

  it("answers 'not-found' when the message has only inline images", async () => {
    const { message } = await makeThread({ from: `inl-${RUN}@example.com`, attachments: [{ filename: 'logo.png', disposition: 'inline' }] })
    expect(await buildMessageAttachmentsZip(everything, message.id)).toEqual({ kind: 'not-found' })
  })
})

describe('listThreads: snooze', () => {
  it('hides a snoozed thread from the inbox until snoozed_until has passed', async () => {
    const from = `snooze-${RUN}@example.com`
    const { thread, message } = await makeThread({ from })
    const inInbox = async () => (await listThreads(everything, { folder: 'inbox', from, limit: 10 })).some((t) => t.id === thread.id)

    await db.update(emailMessages).set({ snoozedUntil: new Date(Date.now() + 3_600_000) }).where(eq(emailMessages.id, message.id))
    expect(await inInbox()).toBe(false)
    expect((await listThreads(everything, { snoozed: true, from, limit: 10 })).some((t) => t.id === thread.id)).toBe(true)

    await db.update(emailMessages).set({ snoozedUntil: new Date(Date.now() - 1000) }).where(eq(emailMessages.id, message.id))
    expect(await inInbox()).toBe(true)
  })
})

describe('getUnreadCounts: per-tab counts', () => {
  it('counts unread inbox threads under the tab of their category, leaving snoozed ones out', async () => {
    const from = `tabs-${RUN}@example.com`
    const before = (await getUnreadCounts(everything)).tabs
    const diff = async () => {
      const now = (await getUnreadCounts(everything)).tabs
      return {
        primary: now.primary - before.primary,
        offers: now.offers - before.offers,
        alerts: now.alerts - before.alerts,
        noise: now.noise - before.noise,
      }
    }
    const plain = await makeThread({ from })
    const offer = await makeThread({ from })
    const alert = await makeThread({ from })
    const noise = await makeThread({ from })
    const snoozedOffer = await makeThread({ from })
    for (const [row, aiCategory] of [[offer, 'offer'], [alert, 'alert'], [noise, 'noise'], [snoozedOffer, 'offer']] as const) {
      await db.update(emailThreads).set({ aiCategory }).where(eq(emailThreads.id, row.thread.id))
    }
    await db.update(emailMessages).set({ snoozedUntil: new Date(Date.now() + 3_600_000) }).where(eq(emailMessages.id, snoozedOffer.message.id))
    expect(await diff()).toEqual({ primary: 1, offers: 1, alerts: 1, noise: 1 })

    await markThreadRead(everything, offer.thread.id)
    await markThreadRead(everything, plain.thread.id)
    expect(await diff()).toEqual({ primary: 0, offers: 0, alerts: 1, noise: 1 })
  })
})

describe('getUnreadCounts: what the badges count', () => {
  it('leaves out noise, alerts, offers, muted labels and snoozed mail, and counts a reply newer than the classified message', async () => {
    const from = `sender-${RUN}@example.com`
    const before = await getUnreadCounts(everything)
    const added = async () => {
      const now = await getUnreadCounts(everything)
      return { inbox: now.inbox - before.inbox, notify: now.notify - before.notify }
    }
    const at = new Date(Date.now() - 60_000)
    const plain = await makeThread({ from })
    const noise = await makeThread({ from, lastMessageAt: at })
    const muted = await makeThread({ from })
    const snoozed = await makeThread({ from })
    const [label] = await db.insert(emailLabels).values({ name: `Muted ${RUN}`, notificationsEnabled: false }).returning()
    try {
      await db.update(emailThreads).set({ aiCategory: 'noise', aiClassifiedMessageId: noise.message.id }).where(eq(emailThreads.id, noise.thread.id))
      await db.update(emailMessages).set({ labelId: label!.id }).where(eq(emailMessages.id, muted.message.id))
      await db.update(emailMessages).set({ snoozedUntil: new Date(Date.now() + 3_600_000) }).where(eq(emailMessages.id, snoozed.message.id))
      expect(await added()).toEqual({ inbox: 4, notify: 1 })

      await db.insert(emailMessages).values({
        threadId: noise.thread.id,
        direction: 'in',
        fromAddress: from,
        toAddress: noise.message.toAddress,
        subject: noise.message.subject,
        receivedAt: new Date(),
      })
      expect(await added()).toEqual({ inbox: 4, notify: 2 })

      // Two more in the first thread are still one row in the list, and opening it reads only that one.
      await db.insert(emailMessages).values(
        [1, 2].map(() => ({ threadId: plain.thread.id, direction: 'in' as const, fromAddress: from, toAddress: plain.message.toAddress, subject: plain.message.subject, receivedAt: new Date() })),
      )
      expect(await added()).toEqual({ inbox: 4, notify: 2 })
      await markThreadRead(everything, plain.thread.id)
      expect(await added()).toEqual({ inbox: 3, notify: 1 })
    } finally {
      await db.update(emailMessages).set({ labelId: null }).where(eq(emailMessages.id, muted.message.id))
      await db.delete(emailLabels).where(eq(emailLabels.id, label!.id))
    }
  })
})
