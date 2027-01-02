import { randomUUID } from 'node:crypto'
import { and, desc, eq, gte, ilike, inArray, isNull, lte, ne, notInArray, or, sql, type SQL } from 'drizzle-orm'
import type { z } from 'zod'
import { config } from '../../shared/config.js'
import { db, dbSubquery } from '../../shared/db/client.js'
import { billingClients, emailMessages, emailSends, emailSequenceEnrollments, emailSequences, emailSuppressions, emailTemplates } from '../../shared/db/schema/index.js'
import { getResendSentCount, sendEmailWithResult, type SendEmailResult } from '../../shared/lib/email.js'
import type { PreparedSend } from './scheduled-send.js'
import { assertCanDeliver, countOutreachSendsToday, EmailSuppressedError, OUTREACH_IDENTITY, OutreachCapError } from './send-guard.js'
import type { SessionUser } from '../../shared/lib/session.js'
import { assertCanSendFrom, mailboxAddresses, sendFromMailboxes } from './mailboxes.js'
import {
  formatMailboxFrom,
  getOutreachMailboxAggregateCap,
  hasConfiguredOutreachMailboxes,
  markMailboxError,
  markMailboxSent,
  pickNextOutreachMailbox,
} from './outreach-mailboxes-service.js'
import { isLocalSmtpHost, sendViaSmtp } from '../../shared/lib/smtp.js'
import { resolvePeriod } from '../../shared/lib/period.js'
import { htmlToPlainText } from './html-to-text.js'
import { inlineStoredImages } from './images-service.js'
import { getEmailSettings, resolveFromAddress, resolveOutreachReplyTo } from './settings-service.js'
import { buildSignature, escapeHtml } from './signature.js'
import { buildUnsubscribeToken } from './unsubscribe-token.js'
import { getSuppressedEmails, suppressEmail } from './unsubscribe-service.js'
import type {
  BulkSendSchema,
  EmailAttachmentSchema,
  EmailFromSchema,
  SendsFilterQuerySchema,
  SendsQuerySchema,
  TemplateCreateSchema,
  TemplateUpdateSchema,
} from './schema.js'
import { emitProspectEvent } from '../../shared/lib/prospect-events.js'
import { pauseSequenceIfBouncing } from './sequences-service.js'
import { tr } from '../../shared/lib/i18n.js'
import { httpError } from '../../shared/lib/http-error.js'
import { classifySendFailure } from '../../shared/lib/failure-codes.js'

type EmailSendRow = typeof emailSends.$inferSelect

/** A send as the API shows it: the raw failure text stays in the row and the log, the answer has only the code. */
export type EmailSendView = Omit<EmailSendRow, 'errorMessage'> & { errorCode: string | null }

export function toSendView(row: EmailSendRow): EmailSendView {
  const { errorMessage, ...rest } = row
  return { ...rest, errorCode: classifySendFailure(errorMessage) }
}

// Volum sub 50/trimitere (decizie Stefan) — delay simplu între emailuri, fără coadă.
const DELAY_BETWEEN_SENDS_MS = 200

/**
 * Full body (text + html) of a freely composed message (1:1 Compose), signature attached.
 * `bodyHtml` is the source (rich-text editor); the plain text is DERIVED from the HTML, not the reverse.
 */
async function composeWithSignature(
  bodyHtml: string,
  from: z.infer<typeof EmailFromSchema>,
  senderUserId: string,
): Promise<{ text: string; html: string }> {
  const sig = await buildSignature(from, senderUserId)
  return {
    text: `${htmlToPlainText(bodyHtml)}${sig.text}`,
    html: `${bodyHtml}${sig.html}`,
  }
}

// ── Templates ────────────────────────────────────────────────────────────────

export async function listTemplates() {
  return db.select().from(emailTemplates).where(isNull(emailTemplates.deletedAt)).orderBy(desc(emailTemplates.createdAt))
}

export async function getTemplate(id: string) {
  const [row] = await db
    .select()
    .from(emailTemplates)
    .where(and(eq(emailTemplates.id, id), isNull(emailTemplates.deletedAt)))
  return row ?? null
}

export async function createTemplate(input: z.infer<typeof TemplateCreateSchema>) {
  const [row] = await db.insert(emailTemplates).values(input).returning()
  return row
}

export async function updateTemplate(id: string, input: z.infer<typeof TemplateUpdateSchema>) {
  const [row] = await db
    .update(emailTemplates)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(emailTemplates.id, id), isNull(emailTemplates.deletedAt)))
    .returning()
  return row ?? null
}

export async function softDeleteTemplate(id: string): Promise<boolean> {
  const [row] = await db
    .update(emailTemplates)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(emailTemplates.id, id), isNull(emailTemplates.deletedAt)))
    .returning({ id: emailTemplates.id })
  return Boolean(row)
}

// ── Send (1:1) ───────────────────────────────────────────────────────────────

/** Everything a new message needs before it is scheduled (scheduled-send.ts sends it). */
export async function prepareSingle(
  me: SessionUser,
  input: {
    to: string[]
    cc: string[]
    subject: string
    body: string
    from: string
    templateId?: string | null
    attachments?: Array<{ filename: string; content: string }>
  },
): Promise<PreparedSend> {
  const { to, cc, subject, body, templateId, from, attachments } = input
  // Sending accepts only the person's own mailboxes (C2); compose is no exception.
  assertCanSendFrom(me, from)
  // Explicit check: a missing templateId would only fail at the FK, with a raw SQL error.
  if (templateId && !(await getTemplate(templateId))) {
    throw httpError(400, 'TEMPLATE_NOT_FOUND')
  }
  const fromAddress = await resolveFromAddress(from)
  const { text, html } = await composeWithSignature(body, from, me.id)
  return {
    mode: 'new',
    fromKey: from,
    fromAddress,
    to,
    cc,
    subject,
    text,
    html,
    body,
    templateId: templateId ?? null,
    newAttachments: attachments ?? [],
    storedAttachments: [],
  }
}

// ── Bulk send: clienți activi per platformă ──────────────────────────────────

export interface PlatformClientRecipient {
  email: string
  nume: string
}

// Populează destinatarii din BulkSendTab cu un click ("Trimite la clienții din <platformă>") —
// aceiași clienți activi ca `invoicing/listClients` (exclude demo/în ștergere/soft-deletați),
// filtrați suplimentar pe platformId și pe email completat (nu toți clienții au unul).
export async function listPlatformClientRecipients(platformId: string): Promise<PlatformClientRecipient[]> {
  const rows = await db
    .select({ email: billingClients.email, name: billingClients.name })
    .from(billingClients)
    .where(
      and(
        eq(billingClients.platformId, platformId),
        isNull(billingClients.deletedAt),
        eq(billingClients.isDemo, false),
        isNull(billingClients.pendingDeletionAt),
      ),
    )
    .orderBy(billingClients.name)

  return rows.filter((r): r is { email: string; name: string } => !!r.email).map((r) => ({ email: r.email, nume: r.name }))
}

function renderBody(template: string, nume?: string): string {
  // {{nume}} e singurul placeholder suportat acum — gol dacă lipsește `nume`.
  return template.replaceAll('{{nume}}', nume ?? '')
}

// 2026-08-11 — link direct în loc de "răspunde cu dezabonare" (text static, procesat manual).
// Fallback pe textul static dacă EMAIL_UNSUBSCRIBE_SECRET nu e configurat încă (buildUnsubscribeToken
// întoarce null) — niciodată un link rupt, dar tot trimitem emailul (nu blocăm bulk-send-ul).
function unsubscribeFooterText(recipientEmail: string): string {
  const token = buildUnsubscribeToken(recipientEmail)
  if (!token) return config.emailUnsubscribeText
  return `Pentru a nu mai primi acest tip de email, dă click aici: ${config.frontendOrigin}/api/email/unsubscribe/${token}`
}

function appendUnsubscribeFooter(body: string, recipientEmail: string): string {
  return `${body}\n\n---\n${unsubscribeFooterText(recipientEmail)}`
}

function unsubscribeFooterHtml(recipientEmail: string): string {
  const token = buildUnsubscribeToken(recipientEmail)
  if (!token) return `<p style="margin-top:16px;font-size:12px;color:#666">${escapeHtml(config.emailUnsubscribeText)}</p>`
  const url = `${config.frontendOrigin}/api/email/unsubscribe/${token}`
  return `<p style="margin-top:16px;font-size:12px;color:#666"><a href="${escapeHtml(url)}" style="color:#666">Dezabonează-te</a></p>`
}

/**
 * RFC 8058 — `List-Unsubscribe` + `List-Unsubscribe-Post` fac clientul de mail (Gmail etc.) să
 * arate un buton nativ "Unsubscribe" lângă expeditor (hover pe email), fără să deschidă niciun
 * link — un POST direct, silențios, pe ruta dedicată (`routes.ts`, aceeași ca link-ul din
 * footer). Fără token (secret neconfigurat), omitem headerele — mai bine fără chip nativ decât
 * un POST care oricum ar eșua (verifyUnsubscribeToken întoarce null fără secret).
 */
function unsubscribeHeaders(recipientEmail: string): Record<string, string> | undefined {
  const token = buildUnsubscribeToken(recipientEmail)
  if (!token) return undefined
  return {
    'List-Unsubscribe': `<${config.frontendOrigin}/api/email/unsubscribe/${token}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export interface SendCampaignEmailParams {
  to: string
  nume?: string
  templateId: string
  from: z.infer<typeof EmailFromSchema>
  batchId?: string | null
  sequenceEnrollmentId?: string | null
  /** Which sequence step and A/B variant this send belongs to (the sequence runner only). */
  sequenceStepId?: string | null
  variant?: 'A' | 'B' | null
  /** Who started it: the person for bulk, null for the sequence job. */
  senderUserId?: string | null
  attachments?: z.infer<typeof EmailAttachmentSchema>[]
}

/**
 * Corpul per-destinatar reutilizat de `bulkSend` ȘI de `jobs/email-sequence-runner.ts` (extras
 * 2026-08-12, vezi PLAN.md „Contract — send-ul reutilizat") — render + footer/headers de
 * dezabonare + inline de poze + trimitere efectivă + insert `email_sends`. NU face dedup/
 * suprimare/plafon — astea rămân la nivelul apelantului (semantica diferă: bulkSend dedupe pe
 * (recipient, templateId), sequence-runner pe status de enrollment).
 */
export async function sendCampaignEmail(params: SendCampaignEmailParams): Promise<{ result: SendEmailResult; row: EmailSendRow }> {
  const { to, nume, templateId, from, batchId = null, sequenceEnrollmentId = null, sequenceStepId = null, variant = null, senderUserId = null, attachments } = params
  const template = await getTemplate(templateId)
  if (!template) throw httpError(400, 'TEMPLATE_NOT_FOUND')
  await assertCanDeliver({ identityKey: from, recipients: [to], senderUserId })

  let fromAddress = await resolveFromAddress(from)
  const sig = await buildSignature(from, senderUserId)
  // template.body e HTML (sursa — editor rich-text, TemplateFormDialog.tsx) — text simplu
  // derivat din el (htmlToPlainText), nu invers.
  const renderedBodyHtml = renderBody(template.body, nume)
  const text = appendUnsubscribeFooter(htmlToPlainText(renderedBodyHtml), to) + sig.text
  // Plain personal email layout: template body + mailbox signature + simple unsubscribe line.
  const html = `${renderedBodyHtml}${sig.html}${unsubscribeFooterHtml(to)}`
  const { html: sendHtml, attachments: inlineImageAttachments } = await inlineStoredImages(html)
  const resolvedAttachments = [
    ...inlineImageAttachments,
    ...(attachments?.map((a) => ({ filename: a.filename, content: Buffer.from(a.content, 'base64') })) ?? []),
  ]
  const renderedSubject = renderBody(template.subject, nume)
  const headers = unsubscribeHeaders(to)
  // The outreach subdomain has no MX: without a Reply-To the replies are lost.
  const replyTo = from === OUTREACH_IDENTITY ? await resolveOutreachReplyTo() : undefined

  let result: SendEmailResult
  let sendStatus: 'sent' | 'bounced' | 'failed' = 'sent'
  let outreachMailboxId: string | null = null

  if (from === OUTREACH_IDENTITY && (await hasConfiguredOutreachMailboxes())) {
    const picked = await pickNextOutreachMailbox()
    if (!picked) throw new OutreachCapError(0)

    const { mailbox, pass } = picked
    const settings = await getEmailSettings()
    if (!settings.outreachRealSendingEnabled && !isLocalSmtpHost(mailbox.smtpHost)) {
      throw httpError(400, 'OUTREACH_REAL_SENDING_DISABLED')
    }

    fromAddress = formatMailboxFrom(mailbox)
    outreachMailboxId = mailbox.id

    const smtpRes = await sendViaSmtp(
      {
        id: mailbox.id,
        host: mailbox.smtpHost,
        port: mailbox.smtpPort,
        secure: mailbox.smtpSecure,
        user: mailbox.address,
        pass,
      },
      {
        from: fromAddress,
        to,
        subject: renderedSubject,
        text,
        html: sendHtml,
        headers,
        replyTo,
        attachments: resolvedAttachments,
      },
    )

    if (smtpRes.ok) {
      await markMailboxSent(mailbox.id)
      result = { ok: true, id: smtpRes.messageId }
      sendStatus = 'sent'
    } else {
      await markMailboxError(mailbox.id, smtpRes.code)
      console.error(`[email] SMTP send via mailbox ${mailbox.id} failed: ${smtpRes.code}`)
      result = { ok: false, error: smtpRes.code }
      if (smtpRes.code === 'SMTP_REJECTED') {
        sendStatus = 'bounced'
        await suppressEmail(to, 'bounce')
      } else {
        sendStatus = 'failed'
      }
    }
  } else {
    result = await sendEmailWithResult({
      to,
      subject: renderedSubject,
      text,
      html: sendHtml,
      from: fromAddress,
      headers,
      replyTo,
      attachments: resolvedAttachments,
    })
    sendStatus = result.ok ? 'sent' : 'failed'
  }

  const [row] = await db
    .insert(emailSends)
    .values({
      templateId,
      recipient: to,
      fromAddress,
      subject: renderedSubject,
      bodyText: text,
      bodyHtml: html,
      status: sendStatus,
      errorMessage: result.ok ? null : result.error,
      resendEmailId: result.id ?? null,
      batchId,
      sequenceEnrollmentId,
      sequenceStepId,
      variant,
      sentByUserId: senderUserId,
      outreachMailboxId,
      kind: sequenceEnrollmentId ? 'sequence' : 'bulk',
    })
    .returning()
  if (!row) throw new Error(tr('errors.email.sendInsertFailed'))

  if (sendStatus === 'bounced') {
    emitProspectEvent('email.bounced', { address: to, sendId: row.id })
    if (sequenceEnrollmentId) await pauseSequenceIfBouncing(sequenceEnrollmentId)
  }

  return { result, row }
}

export interface BulkSendResult {
  sent: number
  skipped: number
  /** Sărite pt. că adresa e în email_suppressions (dezabonată) — separat de `skipped` (deja
   *  trimis anterior), ca Stefan să vadă direct câți s-au dezabonat, nu doar un total ambiguu. */
  suppressed: number
  failed: number
  results: EmailSendView[]
  /** Adresele exacte sărite/dezabonate — dedup și suprimare NU creează niciun rând în
   *  `email_sends` (nimic de trimis), deci fără astea, contorul de mai sus e tot ce vede Stefan
   *  ("Sărit: 3" fără să știe CARE 3) — bug raportat live: nu vedea deloc cui a trimis și cui nu
   *  când tot batch-ul era dedup. Ephemeral ca și `results`-ul de eșec la insert secundar — nu
   *  persistă în DB, doar în răspunsul acestei chemări. */
  skippedRecipients: string[]
  suppressedRecipients: string[]
  /** 2026-08-12 — plafonul zilnic de warm-up (identitatea `outreach`) a fost atins în timpul
   *  acestui batch; restul destinatarilor NU au fost trimiși (nu parțial, fără să spună — vezi
   *  PLAN.md). Mereu gol pt. `from !== 'outreach'`. */
  capBlockedRecipients: string[]
}

export async function bulkSend(me: SessionUser, input: z.infer<typeof BulkSendSchema>): Promise<BulkSendResult> {
  const { templateId, recipients, from, attachments } = input
  assertCanSendFrom(me, from)
  const template = await getTemplate(templateId)
  if (!template) throw httpError(400, 'TEMPLATE_NOT_FOUND')

  const batchId = randomUUID()
  const results: EmailSendView[] = []
  const skippedRecipients: string[] = []
  const suppressedRecipients: string[] = []
  const capBlockedRecipients: string[] = []
  let sent = 0
  let skipped = 0
  let suppressed = 0
  let failed = 0

  let capReached = false

  for (const recipient of recipients) {
    if (capReached) {
      capBlockedRecipients.push(recipient.email)
      continue
    }

    // Failure izolat per destinatar (regula #7 CLAUDE.md) — un rând picat (fie la
    // trimitere, fie la insert) nu oprește restul buclei.
    try {
      // Dedup: query separat mic per destinatar (volum <50 confirmat de Stefan) — mai
      // clar decât un singur IN() gigantic, regula #9 nu cere agregare aici, doar SQL
      // pentru agregări reale pe seturi mari. status != 'failed' — orice status care
      // înseamnă "Resend a acceptat trimiterea" (sent/delivered/bounced/etc.) contează
      // ca deja trimis; doar un eșec la submit permite reîncercarea.
      const [existing] = await db
        .select({ id: emailSends.id })
        .from(emailSends)
        .where(
          and(
            isNull(emailSends.deletedAt),
            eq(emailSends.recipient, recipient.email),
            eq(emailSends.templateId, templateId),
            notInArray(emailSends.status, ['failed', 'cancelled']),
          ),
        )
        .limit(1)

      if (existing) {
        skipped++
        skippedRecipients.push(recipient.email)
        continue
      }

      // The shared gate (send-guard.ts) checks unsubscribes and the outreach cap per recipient;
      // its refusals are sorted into the counters instead of failing the batch.
      const { result, row } = await sendCampaignEmail({
        to: recipient.email,
        nume: recipient.nume,
        templateId,
        from,
        batchId,
        senderUserId: me.id,
        attachments,
      })

      results.push(toSendView(row))
      if (result.ok) sent++
      else failed++
    } catch (err) {
      if (err instanceof EmailSuppressedError) {
        suppressed++
        suppressedRecipients.push(recipient.email)
        continue
      }
      if (err instanceof OutreachCapError) {
        capReached = true
        capBlockedRecipients.push(recipient.email)
        continue
      }
      failed++
      console.error(`[email] bulk-send eșuat pentru ${recipient.email}: ${String(err)}`)
      try {
        const [row] = await db
          .insert(emailSends)
          .values({
            templateId,
            recipient: recipient.email,
            fromAddress: await resolveFromAddress(from),
            subject: renderBody(template.subject, recipient.nume),
            status: 'failed',
            errorMessage: String(err).slice(0, 500),
            batchId,
            sentByUserId: me.id,
            kind: 'bulk',
          })
          .returning()
        if (row) results.push(toSendView(row))
      } catch (insertErr) {
        // Eșec secundar (DB jos etc.) — nu blocăm bucla, doar logăm.
        console.error(`[email] bulk-send: insert de eroare eșuat pentru ${recipient.email}: ${String(insertErr)}`)
      }
    }

    await delay(DELAY_BETWEEN_SENDS_MS)
  }

  return { sent, skipped, suppressed, failed, results, skippedRecipients, suppressedRecipients, capBlockedRecipients }
}

// ── Status livrare (webhook Resend) ─────────────────────────────────────────

export type DeliveryStatus = 'sent' | 'delivered' | 'bounced' | 'complained' | 'delayed' | 'failed'

/**
 * Update de status pt. un rând `email_sends`, pe baza unui eveniment webhook Resend
 * (email.delivered/bounced/complained/delivery_delayed). No-op silențios dacă `emailId`
 * nu se potrivește niciunui rând — nu e o eroare, doar alt tip de mesaj (webhook-uri
 * pt. inbound routing, nu pt. o trimitere a noastră).
 *
 * Bounce sau complaint suprimă adresa (`email_suppressions`) — altfel o secvență de follow-up
 * continuă să trimită pe o adresă moartă (runner-ul verifică doar suppressions, nu
 * `email_sends.status`, vezi email-sequence-runner.ts). Un bounce NU e o dezabonare: punctele de
 * contact devin `bounced`, nu `unsubscribed` (vezi suppressEmail). Un bounce al unei trimiteri din
 * secvență poate pune secvența pe pauză (rata de bounce).
 */
export async function updateSendStatusFromWebhook(
  emailId: string,
  status: DeliveryStatus,
  reason: string | null,
): Promise<void> {
  if (reason) console.error(`[email] delivery event ${status} for Resend email ${emailId}: ${reason}`)
  const [updated] = await db
    .update(emailSends)
    .set({ status, errorMessage: reason, updatedAt: new Date() })
    .where(eq(emailSends.resendEmailId, emailId))
    .returning({ id: emailSends.id, recipient: emailSends.recipient, sequenceEnrollmentId: emailSends.sequenceEnrollmentId })

  if (updated && (status === 'bounced' || status === 'complained')) {
    await suppressEmail(updated.recipient, status === 'bounced' ? 'bounce' : 'complaint')
  }
  if (updated && status === 'bounced') {
    emitProspectEvent('email.bounced', { address: updated.recipient, sendId: updated.id })
    if (updated.sequenceEnrollmentId) await pauseSequenceIfBouncing(updated.sequenceEnrollmentId)
  }
}

/**
 * Engagement (webhook Resend email.opened/email.clicked, 2026-08-11) — doar agregat
 * (open_count/click_count + timestamp la PRIMA apariție, COALESCE, nu suprascris la evenimente
 * repetate), nu un log per-eveniment. No-op silențios dacă `emailId` nu se potrivește niciunui
 * rând, la fel ca `updateSendStatusFromWebhook`. Idempotent la retry-uri Svix (count-ul poate
 * crește ușor peste realitate la retry, acceptabil pt. un rating agregat, no bloat).
 */
export async function recordEngagementEvent(emailId: string, type: 'opened' | 'clicked', clickedUrl: string | null): Promise<void> {
  if (type === 'opened') {
    const [opened] = await db
      .update(emailSends)
      .set({
        openedAt: sql`coalesce(${emailSends.openedAt}, now())`,
        openCount: sql`${emailSends.openCount} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(emailSends.resendEmailId, emailId))
      .returning({ id: emailSends.id, recipient: emailSends.recipient })
    if (opened) emitProspectEvent('email.opened', { address: opened.recipient, sendId: opened.id })
    return
  }
  await db
    .update(emailSends)
    .set({
      clickedAt: sql`coalesce(${emailSends.clickedAt}, now())`,
      clickCount: sql`${emailSends.clickCount} + 1`,
      ...(clickedUrl ? { lastClickedUrl: clickedUrl } : {}),
      updatedAt: new Date(),
    })
    .where(eq(emailSends.resendEmailId, emailId))
}

// ── Sends (istoric) ──────────────────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Condițiile comune celor 3 view-uri pe istoricul de sends (listă/raport/export CSV) —
 * sursă + secvență + engagement + perioadă, exact filtrele din SentTab.tsx. Un singur loc care
 * le traduce în SQL, ca raportul și exportul să numere garantat aceleași rânduri ca tabelul.
 */
export async function buildSendFilterConditions(me: SessionUser, query: z.infer<typeof SendsFilterQuerySchema>): Promise<SQL[]> {
  // An undone send never left; it stays in the table only for the undo itself.
  const conditions: SQL[] = [isNull(emailSends.deletedAt), ne(emailSends.status, 'cancelled')]
  // email.bulk sees every send of the company. Anyone else sees what they sent and what left from
  // their mailboxes, sequences included, like the inbox of those mailboxes.
  if (!me.features.includes('email.bulk')) {
    const addresses = (await mailboxAddresses(me)) ?? []
    const own = or(eq(emailSends.sentByUserId, me.id), sendFromMailboxes(addresses, emailSends.fromAddress))
    if (own) conditions.push(own)
  }
  if (query.source === 'manual') conditions.push(isNull(emailSends.batchId), isNull(emailSends.sequenceEnrollmentId))
  if (query.source === 'bulk') conditions.push(sql`${emailSends.batchId} IS NOT NULL`)
  if (query.source === 'sequence') {
    conditions.push(sql`${emailSends.sequenceEnrollmentId} IS NOT NULL`)
    if (query.sequenceId) {
      conditions.push(
        inArray(
          emailSends.sequenceEnrollmentId,
          dbSubquery.select({ id: emailSequenceEnrollments.id }).from(emailSequenceEnrollments).where(eq(emailSequenceEnrollments.sequenceId, query.sequenceId)),
        ),
      )
    }
  }
  if (query.sentBy === 'me') conditions.push(eq(emailSends.sentByUserId, me.id))
  else if (query.sentBy === 'auto') conditions.push(isNull(emailSends.sentByUserId))
  else if (query.sentBy) conditions.push(eq(emailSends.sentByUserId, query.sentBy))
  if (query.status) conditions.push(eq(emailSends.status, query.status))
  if (query.engagement === 'opened') conditions.push(sql`${emailSends.openCount} > 0`)
  if (query.engagement === 'clicked') conditions.push(sql`${emailSends.clickCount} > 0`)
  if (query.engagement === 'engaged') {
    conditions.push(sql`(${emailSends.openCount} > 0 OR ${emailSends.clickCount} > 0)`)
  } else if (query.engagement === 'unengaged') {
    conditions.push(sql`(${emailSends.openCount} = 0 AND ${emailSends.clickCount} = 0)`)
  } else if (query.engagement === 'unsubscribed') {
    // Real unsubscribes only. Bounces are suppressed too (updateSendStatusFromWebhook) and can
    // be most of the list, so a recipient with a 'bounced' send is left out.
    // `email_sends.recipient` scris literal (NU ${emailSends.recipient}) în subquery-ul aliasat
    // `bs` — bug real găsit 2026-08-27: Drizzle emite coloana neambiguă ca "recipient" simplu
    // (FROM-ul exterior nu are alias), care în interiorul unui `FROM email_sends bs` se leagă
    // de RÂNDUL DIN `bs`, nu de rândul exterior (auto-corelare falsă: bs.recipient = bs.recipient,
    // mereu adevărat) — condiția NOT EXISTS devenea mereu falsă, deci "Dezabonări" arăta 0.
    conditions.push(sql`(
      EXISTS (SELECT 1 FROM ${emailSuppressions} WHERE lower(${emailSuppressions.email}) = lower(email_sends.recipient))
      AND NOT EXISTS (
        SELECT 1 FROM ${emailSends} bs
        WHERE lower(bs.recipient) = lower(email_sends.recipient) AND bs.status = 'bounced'
      )
    )`)
  }
  if (query.period || query.from || query.to) {
    const range = resolvePeriod(query.period, query.from, query.to)
    conditions.push(gte(emailSends.createdAt, range.from), lte(emailSends.createdAt, range.to))
  }
  return conditions
}

export async function buildSendListConditions(me: SessionUser, query: z.infer<typeof SendsQuerySchema>): Promise<SQL[]> {
  const conditions = await buildSendFilterConditions(me, query)
  if (query.templateId) conditions.push(eq(emailSends.templateId, query.templateId))
  if (query.recipient) conditions.push(eq(emailSends.recipient, query.recipient))
  if (query.batchId) conditions.push(eq(emailSends.batchId, query.batchId))
  if (query.batchIds) {
    const ids = query.batchIds.split(',').filter((id) => UUID_RE.test(id))
    if (ids.length > 0) conditions.push(inArray(emailSends.batchId, ids))
  }
  if (query.q) {
    const term = `%${query.q}%`
    const match = or(ilike(emailSends.recipient, term), ilike(emailSends.subject, term), ilike(emailSends.fromAddress, term))
    if (match) conditions.push(match)
  }
  return conditions
}

export async function listSends(me: SessionUser, query: z.infer<typeof SendsQuerySchema>) {
  const conditions = await buildSendListConditions(me, query)

  const [rows, totalRows] = await Promise.all([
    db
      .select()
      .from(emailSends)
      .where(and(...conditions))
      .orderBy(desc(emailSends.createdAt))
      .limit(query.limit)
      .offset(query.offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(emailSends)
      .where(and(...conditions)),
  ])
  const total = totalRows[0]?.total ?? 0

  // 2026-08-11 — Stefan nu vedea nicăieri cine s-a dezabonat (confirmat corect în DB, doar
  // invizibil în UI). Un singur query batched pt. toată pagina (regula #9 CLAUDE.md), nu per rând.
  const suppressed = await getSuppressedEmails(rows.map((r) => r.recipient))
  const items = rows.map((r) => ({ ...toSendView(r), isSuppressed: suppressed.has(r.recipient.trim().toLowerCase()) }))
  return { items, total }
}

function withRates<T extends { sent: number; opened: number; clicked: number }>(row: T) {
  return {
    ...row,
    openRate: row.sent > 0 ? row.opened / row.sent : 0,
    clickRate: row.sent > 0 ? row.clicked / row.sent : 0,
  }
}

/**
 * Raport pe filtrele din SentTab.tsx (sursă, secvență, perioadă) — totaluri + defalcare pe
 * secvență/template, ca Stefan să vadă unde performează engagement-ul, nu doar câte au plecat.
 * Agregare în SQL (regula #9 CLAUDE.md), nu .reduce() peste rânduri aduse în JS.
 */
function withReplyRate<T extends { sent: number; replied: number }>(row: T) {
  return { ...row, replyRate: row.sent > 0 ? row.replied / row.sent : 0 }
}

// „Răspuns" = există un mesaj inbound real de la destinatar SAU de la același DOMENIU, primit
// DUPĂ send-ul respectiv — nu doar starea 'replied' a unei înscrieri în secvență (care rămâne
// NULL/absentă pt. sends manuale/bulk, deci un reply la un email obișnuit era invizibil aici —
// bug raportat de Stefan, 2026-08-27). Matching pe domeniu adăugat aceeași zi (exemplu real:
// outreach trimis la contact@firma.example, răspuns venit de la alt.nume@firma.example —
// altă persoană, aceeași companie) — decizie Stefan: mai sigur să numărăm larg (fals-pozitiv
// minor: cineva de la același domeniu scrie despre altceva) decât să ratăm răspunsuri reale,
// aceeași filozofie ca stopSequencesForReplyFrom (sequences-service.ts).
// COUNT DISTINCT pe destinatar (nu pe rând) — cineva care a primit 3 emailuri din aceeași
// secvență și a răspuns o dată numără o dată, nu de 3 ori.
const REPLIED_EXISTS = sql`EXISTS (
  SELECT 1 FROM email_messages em
  WHERE em.direction = 'in'
    AND (
      lower(trim(em.from_address)) = lower(trim(${emailSends.recipient}))
      OR split_part(lower(trim(em.from_address)), '@', 2) = split_part(lower(trim(${emailSends.recipient})), '@', 2)
    )
    AND COALESCE(em.received_at, em.created_at) > ${emailSends.createdAt}
)`

export async function getSendsReport(me: SessionUser, query: z.infer<typeof SendsFilterQuerySchema>) {
  const conditions = await buildSendFilterConditions(me, query)

  const [totalsRow] = await db
    .select({
      sent: sql<number>`COUNT(*)::int`,
      delivered: sql<number>`COUNT(*) FILTER (WHERE ${emailSends.status} = 'delivered')::int`,
      bounced: sql<number>`COUNT(*) FILTER (WHERE ${emailSends.status} = 'bounced')::int`,
      complained: sql<number>`COUNT(*) FILTER (WHERE ${emailSends.status} = 'complained')::int`,
      failed: sql<number>`COUNT(*) FILTER (WHERE ${emailSends.status} = 'failed')::int`,
      opened: sql<number>`COUNT(*) FILTER (WHERE ${emailSends.openCount} > 0)::int`,
      clicked: sql<number>`COUNT(*) FILTER (WHERE ${emailSends.clickCount} > 0)::int`,
      // Dezabonări PURE (2026-08-26): bounce-urile sunt și ele în email_suppressions
      // (suppressEmail din webhook-ul de bounced) dar nu-s dezabonări reale — excludem
      // recipientii cu vreun send 'bounced'; aceia apar deja la cardul Bounce.
      // `email_sends.recipient` literal, NU ${emailSends.recipient} — vezi comentariul din
      // buildSendFilterConditions (același bug de auto-corelare, găsit 2026-08-27).
      unsubscribed: sql<number>`COUNT(DISTINCT ${emailSends.recipient}) FILTER (WHERE EXISTS (
        SELECT 1 FROM email_suppressions es WHERE es.email = LOWER(TRIM(email_sends.recipient))
      ) AND NOT EXISTS (
        SELECT 1 FROM email_sends bs WHERE LOWER(TRIM(bs.recipient)) = LOWER(TRIM(email_sends.recipient)) AND bs.status = 'bounced'
      ))::int`,
      replied: sql<number>`COUNT(DISTINCT lower(trim(${emailSends.recipient}))) FILTER (WHERE ${REPLIED_EXISTS})::int`,
    })
    .from(emailSends)
    .where(and(...conditions))

  const bySequence = await db
    .select({
      sequenceId: emailSequences.id,
      sequenceName: emailSequences.name,
      sent: sql<number>`COUNT(*)::int`,
      opened: sql<number>`COUNT(*) FILTER (WHERE ${emailSends.openCount} > 0)::int`,
      clicked: sql<number>`COUNT(*) FILTER (WHERE ${emailSends.clickCount} > 0)::int`,
      replied: sql<number>`COUNT(DISTINCT lower(trim(${emailSends.recipient}))) FILTER (WHERE ${REPLIED_EXISTS})::int`,
    })
    .from(emailSends)
    .innerJoin(emailSequenceEnrollments, eq(emailSends.sequenceEnrollmentId, emailSequenceEnrollments.id))
    .innerJoin(emailSequences, eq(emailSequenceEnrollments.sequenceId, emailSequences.id))
    .where(and(...conditions))
    .groupBy(emailSequences.id, emailSequences.name)
    .orderBy(desc(sql`count(*)`))

  const byTemplate = await db
    .select({
      templateId: emailTemplates.id,
      templateName: emailTemplates.name,
      sent: sql<number>`COUNT(*)::int`,
      opened: sql<number>`COUNT(*) FILTER (WHERE ${emailSends.openCount} > 0)::int`,
      clicked: sql<number>`COUNT(*) FILTER (WHERE ${emailSends.clickCount} > 0)::int`,
    })
    .from(emailSends)
    .innerJoin(emailTemplates, eq(emailSends.templateId, emailTemplates.id))
    .where(and(...conditions))
    .groupBy(emailTemplates.id, emailTemplates.name)
    .orderBy(desc(sql`count(*)`))

  return {
    totals: withReplyRate(
      withRates(totalsRow ?? { sent: 0, delivered: 0, bounced: 0, complained: 0, failed: 0, opened: 0, clicked: 0, unsubscribed: 0, replied: 0 }),
    ),
    bySequence: bySequence.map((row) => withReplyRate(withRates(row))),
    byTemplate: byTemplate.map(withRates),
  }
}

export function csvEscape(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

function sendSourceLabel(row: { batchId: string | null; sequenceEnrollmentId: string | null }): string {
  if (row.batchId) return 'bulk'
  if (row.sequenceEnrollmentId) return 'secventa'
  return 'manual'
}

/**
 * Export CSV pe aceleași filtre ca raportul/tabelul — plafonat la 5000 rânduri (generos pt.
 * volumul unui singur outreach solo, vezi DELAY_BETWEEN_SENDS_MS mai sus; evită un export
 * nemărginit pe un `ytd` fără alt filtru).
 */
export async function exportSendsCsv(me: SessionUser, query: z.infer<typeof SendsFilterQuerySchema>): Promise<string> {
  const conditions = await buildSendFilterConditions(me, query)
  const rows = await db.select().from(emailSends).where(and(...conditions)).orderBy(desc(emailSends.createdAt)).limit(5000)

  const header = ['data', 'sursa', 'de_la', 'catre', 'subiect', 'stare', 'cod_eroare', 'deschideri', 'click-uri', 'dezabonat']
  if (rows.length === 0) return header.join(',')

  const suppressed = await getSuppressedEmails(rows.map((r) => r.recipient))
  const lines = rows.map((r) =>
    [
      r.createdAt.toISOString(),
      sendSourceLabel(r),
      r.fromAddress ?? '',
      r.recipient,
      r.subject,
      r.status,
      classifySendFailure(r.errorMessage) ?? '',
      String(r.openCount),
      String(r.clickCount),
      suppressed.has(r.recipient.trim().toLowerCase()) ? 'da' : 'nu',
    ]
      .map(String)
      .map(csvEscape)
      .join(','),
  )
  return [header.join(','), ...lines].join('\n')
}

/**
 * Cele mai recente N batch-uri bulk distincte (după cea mai recentă trimitere din fiecare) —
 * BulkSendTab.tsx seedează `batchIds` din URL cu astea la prima încărcare a paginii, ca istoricul
 * să fie vizibil din oficiu, nu doar printr-un URL construit manual (bug raportat live de Stefan).
 */
export async function getRecentBatchIds(limit: number): Promise<string[]> {
  const rows = await db
    .select({ batchId: emailSends.batchId, lastAt: sql<string>`max(${emailSends.createdAt})` })
    .from(emailSends)
    .where(and(isNull(emailSends.deletedAt), sql`${emailSends.batchId} IS NOT NULL`))
    .groupBy(emailSends.batchId)
    .orderBy(desc(sql`max(${emailSends.createdAt})`))
    .limit(limit)
  return rows.map((r) => r.batchId).filter((id): id is string => id !== null)
}

// ── Consum Resend (plan gratuit: 200/zi, 3000/lună) ─────────────────────────

/**
 * Numără trimiterile reale către Resend dintr-o fereastră de timp — SUM SQL, regula #9
 * CLAUDE.md. Două surse: `email_sends` (Compose 1:1 + bulk + reply/forward de thread, toate
 * oglindite acolo acum, `status != 'failed'` — 'failed' înseamnă Resend n-a acceptat niciodată
 * submit-ul, deci nu consumă cota) și `email_messages` (direction='out') doar pt. rânduri
 * istorice, trimise înainte ca reply/forward să înceapă să oglindească în `email_sends`
 * (2026-09-07) — excluse explicit dacă `resend_email_id`-ul e deja numărat acolo, ca să nu
 * se dubleze.
 */
async function countSendsSince(from: Date): Promise<number> {
  const [sends, replies] = await Promise.all([
    db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(emailSends)
      .where(and(isNull(emailSends.deletedAt), notInArray(emailSends.status, ['failed', 'cancelled']), gte(emailSends.createdAt, from))),
    db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(emailMessages)
      .where(
        and(
          isNull(emailMessages.deletedAt),
          eq(emailMessages.direction, 'out'),
          gte(emailMessages.createdAt, from),
          sql`(${emailMessages.resendEmailId} IS NULL OR NOT EXISTS (
            SELECT 1 FROM ${emailSends} WHERE ${emailSends.resendEmailId} = ${emailMessages.resendEmailId}
          ))`,
        ),
      ),
  ])
  return (sends[0]?.count ?? 0) + (replies[0]?.count ?? 0)
}

export interface SendQuotaUsage {
  today: number
  month: number
  dailyLimit: number
  monthlyLimit: number
}

/**
 * Preferă totalul REAL de la Resend (cont întreg — vede și alertele dash trimise direct, și
 * emailurile automate din vanagreen, pe alt user SMTP dar ACELAȘI cont) — vezi
 * shared/lib/email.ts::getResendSentCount. Cade pe numărătoarea locală (doar `email_sends`/
 * `email_messages` din acest repo) dacă Resend nu răspunde, ca „Azi/Luna asta" să nu dispară
 * complet la un blip de rețea.
 */
export async function getSendQuotaUsage(): Promise<SendQuotaUsage> {
  const now = new Date()
  const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))

  const [todayResend, monthResend] = await Promise.all([
    getResendSentCount(startOfDay, now),
    getResendSentCount(startOfMonth, now),
  ])
  const [today, month] =
    todayResend !== null && monthResend !== null
      ? [todayResend, monthResend]
      : await Promise.all([countSendsSince(startOfDay), countSendsSince(startOfMonth)])

  return { today, month, dailyLimit: config.resendDailyLimit, monthlyLimit: config.resendMonthlyLimit }
}

// ── Warm-up outreach (2026-08-12) ────────────────────────────────────────────

export interface OutreachCapStatus {
  cap: number
  usedToday: number
  remaining: number
}

/** Verificat înainte de fiecare send pe identitatea outreach (bulk SAU secvență) — dacă
 *  `remaining <= 0`, send-ul se amână/oprește (vezi bulkSend + jobs/email-sequence-runner.ts).
 *  Plafon manual, editabil din Setări Email — nu mai există rampă automată (decizie Stefan,
 *  2026-08-17): el urcă/coboară cap-ul singur pe măsură ce vede cum merge livrarea. */
export async function getOutreachCapStatus(): Promise<OutreachCapStatus> {
  if (await hasConfiguredOutreachMailboxes()) {
    return getOutreachMailboxAggregateCap()
  }
  const { outreachDailyCap: cap } = await getEmailSettings()
  const usedToday = await countOutreachSendsToday()
  return { cap, usedToday, remaining: Math.max(0, cap - usedToday) }
}
